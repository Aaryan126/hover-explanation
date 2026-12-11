// ============================================
// WordWise Background Service Worker (WebLLM)
// Handles local LLM inference and caching
// ============================================

import {
  initializeEngine,
  generateExplanation,
  generateExplanationStreaming,
  isEngineReady,
  getInitStatus,
  setModel,
  getCurrentModelId,
  getActiveModelTier
} from './webllm-service.js';
import { resetEngine, isModelCached } from './webllm-service.js';
import { createModelRetention } from './model-retention.js';
import { createCachedModelPreloader } from './model-preload.js';

import { registerSelectionMenu } from './selection-menu.js';
import { registerPdfNavigation } from './pdf-navigation.js';

registerSelectionMenu();
registerPdfNavigation();

import {
  MODELS,
  MODEL_STORAGE_KEY,
  detectDefaultModelId,
  resolveModelId
} from './model-config.js';

import {
  getSavedTerms,
  toggleSaveTerm,
  removeSavedTerm,
  isTermSaved
} from './saved-terms-service.js';

import {
  CACHE_PREFIX,
  getCacheKey,
  isCacheEntryExpired
} from './cache-keys.js';

import {
  DEFAULT_DEPTH,
  getDepthStyle,
  getFollowupStyle
} from './explanation-styles.js';

import {
  startKeepAlive,
  stopKeepAlive
} from './memory-opt-service.js';

// Storage key for the Memory Opt popup toggle.
// true (default)  = preload cached models + unload after 30 minutes idle
// false           = keep-alive pings, model stays resident
const MEMORY_OPT_KEY = "memoryOptim";

// Cache configuration
// (prefix, expiry and key-building live in cache-keys.js)

// Track active streaming requests for cancellation
let activeStreamingRequest = null;

// Request queue to handle WebLLM's single-threaded nature
let requestQueue = [];
let isProcessingRequest = false;

// Timeout mechanism to abandon slow requests
const ABANDON_TIMEOUT_MS = 2000; // Abandon after 2 seconds if new request comes
let currentProcessingTimeout = null;
let abandonedRequests = new Set(); // Track abandoned request IDs

console.log("[WordWise Background] Service worker initialized with WebLLM");

// Initialize WebLLM engine on startup
let engineInitPromise = null;
let memoryOptEnabled = true;
const modelRetention = createModelRetention({
  keepAlive: () => startKeepAlive(() => {
    const status = getInitStatus();
    if (!memoryOptEnabled && !status.isReady && !status.isInitializing) {
      engineInitPromise = null;
      startEngineInitialization();
    }
  }),
  stopKeepAlive,
  release: () => {
    engineInitPromise = null;
    resetEngine();
    chrome.storage.local.set({ webllmReady: false, webllmProgress: 'Unloaded after 30 minutes idle' });
  }
});

async function withModelRetention(operation) {
  const complete = modelRetention.begin();
  try { return await operation(); }
  finally { complete(); }
}

// ============================================
// Initialize Engine (on request or cached-model preload)
// ============================================
function startEngineInitialization() {
  if (!engineInitPromise) {
    const finishRetention = modelRetention.begin();
    console.log("[WordWise Background] Starting WebLLM engine initialization...");
    engineInitPromise = initializeEngine((progress) => {
      console.log(`[WordWise Background] Model loading: ${progress.text}`);
      // Store progress in chrome.storage for popup to display
      chrome.storage.local.set({
        webllmProgress: progress.text,
        webllmReady: false
      });
    }).then(() => {
      console.log("[WordWise Background] WebLLM engine ready");
      chrome.storage.local.set({
        webllmReady: true,
        webllmProgress: "Ready"
      });
    }).catch(error => {
      console.error("[WordWise Background] Engine initialization failed:", error);
      chrome.storage.local.set({
        webllmReady: false,
        webllmProgress: `Error: ${error.message}`
      });
    }).finally(finishRetention);
  }
  return engineInitPromise;
}

const preloadCachedModel = createCachedModelPreloader({
  getSelection: async () => {
    const stored = await chrome.storage.local.get(['serviceEnabled', MODEL_STORAGE_KEY]);
    return {
      enabled: stored.serviceEnabled !== false,
      modelId: await resolveModelId(stored[MODEL_STORAGE_KEY])
    };
  },
  hasModelInCache: isModelCached,
  load: async () => {
    if (isEngineReady()) {
      modelRetention.touch();
      return;
    }
    // Re-enter initialization even if a previous background load failed.
    engineInitPromise = null;
    await startEngineInitialization();
    if (!isEngineReady()) throw new Error('Cached model could not be initialized');
  }
});

// Deliberate entry points only: status polling and unrelated worker wakeups
// must not reload a model just released by the idle timer.
chrome.runtime.onStartup.addListener(() => {
  preloadCachedModel().catch(error => console.warn('[WebLLM] Preload failed:', error));
});

// ============================================
// Memory Opt Setting
// Applies the popup toggle: ON (default) keeps bounded retention;
// behavior; OFF restores the always-warm model via keep-alive pings.
// ============================================
async function applyMemoryOptSetting() {
  try {
    const stored = await chrome.storage.local.get([MEMORY_OPT_KEY]);
    const memoryOptOn = stored[MEMORY_OPT_KEY] !== false; // default: ON
    memoryOptEnabled = memoryOptOn;
    modelRetention.configure(memoryOptOn, isEngineReady() || getInitStatus().isInitializing);

    if (memoryOptOn) {
      console.log("[WordWise Background] Memory Opt ON — unload after 30 minutes idle");
      return;
    }

    console.log("[WordWise Background] Memory Opt OFF — keeping model resident");

    // Load now so the model is warm even before the first hover
    if (!isEngineReady() && !getInitStatus().isInitializing) {
      engineInitPromise = null;
      startEngineInitialization();
    }
  } catch (error) {
    console.error("[WordWise Background] Error applying Memory Opt setting:", error);
  }
}

// Apply on worker start (covers restarts while the setting is OFF)
applyMemoryOptSetting();

// Re-apply whenever the user flips the toggle in the popup
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[MEMORY_OPT_KEY]) {
    console.log(`[WordWise Background] Memory Opt changed to: ${changes[MEMORY_OPT_KEY].newValue}`);
    applyMemoryOptSetting();
  }
});

// ============================================
// Message Listener
// ============================================
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log("[WordWise Background] Received message:", request);

  if (request.action === "preloadCachedModel") {
    preloadCachedModel().then(
      preloaded => sendResponse({ success: true, preloaded }),
      error => sendResponse({ success: false, error: error.message })
    );
    return true;
  }

  if (request.action === "getExplanation") {
    withModelRetention(() => handleExplanationRequest(request.term, request.context, request.depth, sendResponse));
    return true; // Keep message channel open for async response
  }

  if (request.action === "getExplanationStreaming") {
    modelRetention.touch();
    queueStreamingRequest(request.term, sender.tab?.id ?? null, request.requestId, request.context, request.depth, request.followup);
    return false; // Streaming handled via separate messages
  }

  if (request.action === "clearCache") {
    clearAllCache(sendResponse);
    return true;
  }

  if (request.action === "getCacheStats") {
    getCacheStats(sendResponse);
    return true;
  }

  if (request.action === "getWebLLMStatus") {
    getWebLLMStatus(sendResponse);
    return true;
  }

  if (request.action === "toggleSaveTerm") {
    toggleSaveTerm(request.entry).then(sendResponse);
    return true;
  }

  if (request.action === "getSavedTerms") {
    getSavedTerms().then((entries) => sendResponse({ success: true, entries }));
    return true;
  }

  if (request.action === "removeSavedTerm") {
    removeSavedTerm(request.id).then(sendResponse);
    return true;
  }

  if (request.action === "initializeWebLLM") {
    withModelRetention(() => initializeWebLLM(sendResponse));
    return true;
  }

  if (request.action === "getModelInfo") {
    getModelInfo(sendResponse);
    return true;
  }

  if (request.action === "setModel") {
    withModelRetention(() => handleSetModel(request.modelId, sendResponse));
    return true;
  }
});

// ============================================
// Get WebLLM Status
// ============================================
function getWebLLMStatus(sendResponse) {
  const status = getInitStatus();
  chrome.storage.local.get(['webllmProgress'], (result) => {
    sendResponse({
      success: true,
      status: {
        // Live in-memory state is authoritative — with idle unloading,
        // a stored "ready" flag can be stale after the worker restarts
        isReady: status.isReady,
        isInitializing: status.isInitializing,
        progress: result.webllmProgress || "Not initialized"
      }
    });
  });
}

// ============================================
// Initialize WebLLM (on-demand)
// ============================================
async function initializeWebLLM(sendResponse) {
  try {
    await startEngineInitialization();
    sendResponse({ success: true, message: "WebLLM initialized" });
  } catch (error) {
    sendResponse({ success: false, error: error.message });
  }
}

// ============================================
// Model Selection (popup support)
// ============================================

// Report the selectable models, the currently loaded model, and
// whether the saved choice differs from the device's detected default
async function getModelInfo(sendResponse) {
  try {
    const stored = await chrome.storage.local.get([MODEL_STORAGE_KEY]);
    const savedModelId = MODELS.some(model => model.id === stored[MODEL_STORAGE_KEY])
      ? stored[MODEL_STORAGE_KEY] : null;
    const loadedModelId = getCurrentModelId();
    const detectedDefaultId = await detectDefaultModelId();

    sendResponse({
      success: true,
      models: MODELS,
      savedModelId,
      loadedModelId,
      detectedDefaultId
    });
  } catch (error) {
    console.error("[WordWise Background] Error getting model info:", error);
    sendResponse({ success: false, error: error.message });
  }
}

// Persist a new model choice and reload the engine with it
async function handleSetModel(modelId, sendResponse) {
  try {
    const result = await setModel(modelId);
    console.log(`[WordWise Background] Model switch complete: ${modelId}`);
    sendResponse({ success: true, ...result });
  } catch (error) {
    console.error("[WordWise Background] Model switch failed:", error);
    sendResponse({ success: false, error: error.message });
  }
}

// ============================================
// Helper: Safe Message Sending
// ============================================
function safeSendMessage(tabId, message) {
  try {
    const delivery = tabId == null
      ? chrome.runtime.sendMessage(message)
      : chrome.tabs.sendMessage(tabId, message);
    delivery.catch(error => console.debug('[WordWise Background] Receiver closed:', error.message));
  } catch (error) {
    console.error(`[WordWise Background] Failed to send message to tab ${tabId}:`, error);
  }
}

// ============================================
// Queue Management for Single-Threaded WebLLM
// ============================================
function queueStreamingRequest(term, tabId, requestId, context, depth, followup) {
  console.log(`[WordWise Background] Queueing request for: "${term}" (ID: ${requestId})`);

  // Clear the entire queue when a new request comes in
  // This ensures only the latest request is processed
  requestQueue = [{
    term: term,
    tabId: tabId,
    requestId: requestId,
    context: context || "",
    depth: depth || DEFAULT_DEPTH,
    followup: followup || null,
    timestamp: Date.now()
  }];

  if (isProcessingRequest) {
    console.log(`[WordWise Background] WebLLM busy, queued latest request. Will process after current completes (ID: ${requestId})`);

    // TIMEOUT LOGIC: Set timeout to abandon current request if it takes too long
    if (currentProcessingTimeout) {
      clearTimeout(currentProcessingTimeout);
    }

    currentProcessingTimeout = setTimeout(() => {
      if (activeStreamingRequest && !activeStreamingRequest.cancelled) {
        console.log(`[WordWise Background] ⏱️ TIMEOUT: Abandoning slow request (ID: ${activeStreamingRequest.requestId})`);
        abandonedRequests.add(activeStreamingRequest.requestId);
        activeStreamingRequest.abandoned = true;
        activeStreamingRequest.cancelled = true; // Also mark as cancelled to stop sending updates
      }
      currentProcessingTimeout = null;
    }, ABANDON_TIMEOUT_MS);

    console.log(`[WordWise Background] ⏱️ Set ${ABANDON_TIMEOUT_MS}ms timeout for current request`);
  } else {
    console.log(`[WordWise Background] WebLLM ready, processing immediately (ID: ${requestId})`);
    processNextRequest();
  }
}

async function processNextRequest() {
  // If already processing, return (will be called again when current finishes)
  if (isProcessingRequest) {
    console.log(`[WordWise Background] Already processing, skipping`);
    return;
  }

  // If queue is empty, nothing to do
  if (requestQueue.length === 0) {
    console.log(`[WordWise Background] Queue empty, nothing to process`);
    return;
  }

  // Clear any existing timeout since we're starting a new request
  if (currentProcessingTimeout) {
    clearTimeout(currentProcessingTimeout);
    currentProcessingTimeout = null;
  }

  // Get the next request and mark as processing
  const request = requestQueue[0];
  isProcessingRequest = true;

  console.log(`[WordWise Background] Starting to process request for: "${request.term}" (ID: ${request.requestId})`);

  try {
    await withModelRetention(() => handleExplanationRequestStreaming(request.term, request.tabId, request.requestId, request.context, request.depth, request.followup));
  } catch (error) {
    console.error(`[WordWise Background] Error processing request:`, error);
    // Send error to content script
    safeSendMessage(request.tabId, {
      action: "streamError",
      error: error.message || "Failed to generate explanation",
      requestId: request.requestId
    });
  } finally {
    // CRITICAL FIX: Only remove if this request is still at the front of the queue
    // (queue might have been replaced with a new request while we were processing)
    if (requestQueue.length > 0 && requestQueue[0].requestId === request.requestId) {
      console.log(`[WordWise Background] Removing completed request from queue (ID: ${request.requestId})`);
      requestQueue.shift();
    } else {
      console.log(`[WordWise Background] Request was replaced while processing, queue already updated`);
    }

    isProcessingRequest = false;

    console.log(`[WordWise Background] Finished processing. Queue length: ${requestQueue.length}`);

    // Process next request if any
    if (requestQueue.length > 0) {
      console.log(`[WordWise Background] Processing next queued request...`);
      // Use setTimeout to avoid deep recursion and give other tasks a chance
      setTimeout(() => processNextRequest(), 0);
    }
  }
}

// ============================================
// Main Handler: Get Explanation (Streaming)
// ============================================
async function handleExplanationRequestStreaming(term, tabId, requestId, context, depth, followup) {
  console.log(`[WordWise Background] Handling streaming request for term: "${term}" (ID: ${requestId})`);

  // Resolve the style variant: follow-up actions take precedence over depth modes
  const variant = followup ? "fu-" + followup : (depth || DEFAULT_DEPTH);
  const style = followup ? getFollowupStyle(followup) : getDepthStyle(depth);

  if (!style) {
    console.error(`[WordWise Background] Unknown style variant: "${variant}" (ID: ${requestId})`);
    safeSendMessage(tabId, {
      action: "streamError",
      error: "Unknown explanation style",
      requestId: requestId
    });
    return;
  }

  // Cancel any active streaming request
  if (activeStreamingRequest) {
    console.log(`[WordWise Background] Cancelling previous request: ${activeStreamingRequest.requestId}`);
    activeStreamingRequest.cancelled = true;
  }

  // Create new request tracker
  const requestTracker = {
    requestId: requestId,
    cancelled: false
  };
  activeStreamingRequest = requestTracker;

  try {
    // Check if service is enabled
    const serviceState = await chrome.storage.local.get(['serviceEnabled']);
    const serviceEnabled = serviceState.serviceEnabled !== undefined ? serviceState.serviceEnabled : true;

    if (!serviceEnabled) {
      console.log(`[WordWise Background] Service is disabled, ignoring request`);
      if (!requestTracker.cancelled) {
        safeSendMessage(tabId, {
          action: "streamError",
          error: "Service is disabled",
          requestId: requestId
        });
      }
      return;
    }

    // Check cache first (keyed by term + context + style variant)
    const cached = await getCachedExplanation(term, context, variant);
    if (cached) {
      console.log(`[WordWise Background] Cache hit for: "${term}" (${variant})`);
      if (!requestTracker.cancelled) {
        safeSendMessage(tabId, {
          action: "streamComplete",
          explanation: cached.text,
          cached: true,
          saved: await isTermSaved(term, context),
          requestId: requestId
        });
      }
      return;
    }

    console.log(`[WordWise Background] Cache miss for: "${term}" (${variant}). Generating with streaming...`);

    // Check if cancelled before generation
    if (requestTracker.cancelled) {
      console.log(`[WordWise Background] Request cancelled before generation (ID: ${requestId})`);
      return;
    }

    let fullExplanation;

    // Wait for the local engine if it's still loading (no remote fallback)
    if (!isEngineReady()) {
      console.log(`[WordWise Background] Local model not ready, waiting for initialization...`);

      if (!requestTracker.cancelled) {
        safeSendMessage(tabId, {
          action: "streamChunk",
          text: "Loading local model…",
          requestId: requestId
        });
      }

      await startEngineInitialization();
    }

    console.log(`[WordWise Background] Generating with local model...`);

    // Generate explanation with local model streaming (context + style aware)
    fullExplanation = await generateExplanationStreaming(
      term,
      context,
      (partialText) => {
        // Only send chunks if not cancelled
        if (!requestTracker.cancelled) {
          safeSendMessage(tabId, {
            action: "streamChunk",
            text: partialText,
            requestId: requestId
          });
        }
      },
      (progress) => {
        console.log(`[WordWise Background] Generation progress: ${progress.text}`);
      },
      () => requestTracker.cancelled, // Pass cancellation check function
      style
    );

    console.log(`[WordWise Background] Local generation complete for: "${term}"`);

    // Check if cancelled or abandoned before caching
    const wasAbandoned = abandonedRequests.has(requestId);

    if (requestTracker.cancelled || requestTracker.abandoned || wasAbandoned) {
      const reason = wasAbandoned ? 'abandoned (timeout)' : 'cancelled';
      console.log(`[WordWise Background] ⏱️ Request ${reason}, not caching (ID: ${requestId})`);

      // Clean up abandoned request tracking
      if (wasAbandoned) {
        abandonedRequests.delete(requestId);
      }

      return;
    }

    // Cache the result (only for successful, non-abandoned requests)
    await cacheExplanation(term, fullExplanation, context, variant);

    // Send completion message only if not cancelled
    if (!requestTracker.cancelled && !requestTracker.abandoned) {
      safeSendMessage(tabId, {
        action: "streamComplete",
        explanation: fullExplanation,
        cached: false,
        saved: await isTermSaved(term, context),
        requestId: requestId
      });
    }

    console.log(`[WordWise Background] Successfully generated and cached: "${term}" (ID: ${requestId})`);

  } catch (error) {
    console.error(`[WordWise Background] Error in streaming explanation:`, error);
    // Only send error if not cancelled
    if (!requestTracker.cancelled) {
      safeSendMessage(tabId, {
        action: "streamError",
        error: error.message || "Failed to generate explanation",
        requestId: requestId
      });
    }
  } finally {
    // Clear active request if this was the active one
    if (activeStreamingRequest === requestTracker) {
      activeStreamingRequest = null;
    }
  }
}

// ============================================
// Main Handler: Get Explanation (Non-streaming fallback)
// ============================================
async function handleExplanationRequest(term, context, depth, sendResponse) {
  console.log(`[WordWise Background] Handling request for term: "${term}"`);

  try {
    // Check if service is enabled
    const serviceState = await chrome.storage.local.get(['serviceEnabled']);
    const serviceEnabled = serviceState.serviceEnabled !== undefined ? serviceState.serviceEnabled : true;

    if (!serviceEnabled) {
      console.log(`[WordWise Background] Service is disabled, ignoring request`);
      sendResponse({ success: false, error: "Service is disabled" });
      return;
    }

    // Check cache first (keyed by term + context + style variant)
    const cached = await getCachedExplanation(term, context, depth || DEFAULT_DEPTH);
    if (cached) {
      console.log(`[WordWise Background] Cache hit for: "${term}"`);
      sendResponse({ success: true, explanation: cached.text, cached: true });
      return;
    }

    console.log(`[WordWise Background] Cache miss for: "${term}". Generating with WebLLM...`);

    // Ensure engine is initialized
    if (!isEngineReady()) {
      console.log(`[WordWise Background] Engine not ready, initializing...`);
      await startEngineInitialization();
    }

    // Generate explanation using WebLLM (context + style aware)
    const style = getDepthStyle(depth);
    const explanation = await generateExplanation(term, context, (progress) => {
      console.log(`[WordWise Background] Generation progress: ${progress.text}`);
    }, style);

    // Cache the result
    await cacheExplanation(term, explanation, context, depth || DEFAULT_DEPTH);

    console.log(`[WordWise Background] Successfully generated and cached: "${term}"`);
    sendResponse({ success: true, explanation: explanation, cached: false });

  } catch (error) {
    console.error(`[WordWise Background] Error fetching explanation:`, error);
    sendResponse({
      success: false,
      error: error.message || "Failed to generate explanation"
    });
  }
}

// ============================================
// Cache Management Functions
// ============================================

// Get cached explanation (keyed by term + context + style variant + model tier)
async function getCachedExplanation(term, context, variant) {
  const tier = await getActiveModelTier();
  const key = getCacheKey(term, context, variant, tier);
  const result = await chrome.storage.local.get(key);

  if (!result[key]) {
    return null;
  }

  const cached = result[key];

  // Check if cache is expired
  if (isCacheEntryExpired(cached, Date.now())) {
    console.log(`[WordWise Background] Cache expired for: "${term}"`);
    await chrome.storage.local.remove(key);
    return null;
  }

  return cached;
}

// Save explanation to cache (keyed by term + context + style variant + model tier)
async function cacheExplanation(term, explanation, context, variant) {
  const tier = await getActiveModelTier();
  const key = getCacheKey(term, context, variant, tier);
  const cacheEntry = {
    text: explanation,
    timestamp: Date.now()
  };

  await chrome.storage.local.set({ [key]: cacheEntry });
  console.log(`[WordWise Background] Cached explanation for: "${term}"`);
}

// Clear all cached explanations
async function clearAllCache(sendResponse) {
  try {
    const allData = await chrome.storage.local.get(null);
    const keysToRemove = Object.keys(allData).filter(key => key.startsWith(CACHE_PREFIX));

    if (keysToRemove.length > 0) {
      await chrome.storage.local.remove(keysToRemove);
      console.log(`[WordWise Background] Cleared ${keysToRemove.length} cached explanations`);
    }

    sendResponse({ success: true, cleared: keysToRemove.length });
  } catch (error) {
    console.error("[WordWise Background] Error clearing cache:", error);
    sendResponse({ success: false, error: error.message });
  }
}

// Get cache statistics
async function getCacheStats(sendResponse) {
  try {
    const allData = await chrome.storage.local.get(null);
    const cacheKeys = Object.keys(allData).filter(key => key.startsWith(CACHE_PREFIX));

    const stats = {
      totalCached: cacheKeys.length,
      cacheKeys: cacheKeys.map(key => key.replace(CACHE_PREFIX, ""))
    };

    console.log("[WordWise Background] Cache stats:", stats);
    sendResponse({ success: true, stats: stats });
  } catch (error) {
    console.error("[WordWise Background] Error getting cache stats:", error);
    sendResponse({ success: false, error: error.message });
  }
}
