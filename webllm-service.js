// ============================================
// WordWise WebLLM Service
// Handles local LLM inference using WebLLM
// ============================================

import * as webllm from "@mlc-ai/web-llm";

import { DEFAULT_DEPTH, getDepthStyle, getFollowupStyle } from "./explanation-styles.js";

import {
  MODELS,
  MODEL_STORAGE_KEY,
  getModelById,
  resolveModelId
} from './model-config.js';

// Configuration
const MAX_TOKENS = 150; // Fallback cap; styles override this with their own maxTokens
const TEMPERATURE = 0.7;
const STREAM_THROTTLE_MS = 50; // Throttle stream updates for smoother display

// Shared system prompt: context may be used to disambiguate, but the answer
// must always read as a direct definition of the term itself
const SYSTEM_PROMPT =
  "You explain terms clearly and concisely. Answer as a direct definition of the " +
  "term itself. Never mention the sentence it appeared in, the word 'context', or " +
  "phrases like 'in this context' or 'it refers to'. If the term stands for " +
  "something specific, weave that naturally into the definition.";

// State management
let engine = null;
let isInitializing = false;
let isReady = false;
let currentModelId = null; // Model the loaded engine was built with

// Guards against stale loads: every reset/init bumps the generation, so
// a CreateMLCEngine call that finishes after a newer init started can be
// detected, discarded and unloaded instead of overwriting fresh state
// (which would leak a second copy of the weights in GPU/RAM)
let initGeneration = 0;
let initPromise = null;

// ============================================
// Model Selection
// The model comes from the user's saved choice in the popup,
// falling back to the hardware-based default on first run.
// ============================================
async function resolveTargetModelId() {
  const result = await chrome.storage.local.get([MODEL_STORAGE_KEY]);
  return resolveModelId(result[MODEL_STORAGE_KEY]);
}

async function isModelCached(modelId) {
  return webllm.hasModelInCache(modelId);
}

// ============================================
// Initialize WebLLM Engine
// Concurrent callers join the in-flight init via
// `initPromise` instead of polling state flags.
// ============================================
async function initializeEngine(progressCallback) {
  if (isReady && engine) {
    console.log("[WebLLM] Engine already initialized");
    return engine;
  }

  if (initPromise) {
    console.log("[WebLLM] Engine initialization already in progress, joining it");
    return initPromise;
  }

  const generation = ++initGeneration;
  isInitializing = true;

  initPromise = (async () => {
    try {
      const modelId = await resolveTargetModelId();
      console.log(`[WebLLM] Initializing engine with model: ${modelId}`);

      const newEngine = await webllm.CreateMLCEngine(modelId, {
        initProgressCallback: (progress) => {
          console.log(`[WebLLM] Loading progress: ${progress.text}`);
          if (progressCallback) {
            progressCallback(progress);
          }
        }
      });

      // A reset or model switch started while we were loading —
      // this engine is stale, release it and don't publish it
      if (generation !== initGeneration) {
        console.log("[WebLLM] Discarding stale engine load (superseded by newer init)");
        try {
          if (typeof newEngine.unload === "function") {
            newEngine.unload();
          }
        } catch (unloadError) {
          console.warn("[WebLLM] Stale engine unload failed:", unloadError);
        }
        return engine;
      }

      engine = newEngine;
      currentModelId = modelId;
      isReady = true;
      console.log("[WebLLM] Engine initialized successfully");
      return engine;

    } catch (error) {
      console.error("[WebLLM] Failed to initialize engine:", error);
      throw new Error(`WebLLM initialization failed: ${error.message}`);
    } finally {
      if (generation === initGeneration) {
        isInitializing = false;
        initPromise = null;
      }
    }
  })();

  return initPromise;
}

// ============================================
// Switch Models
// Saves the user's choice, unloads the current weights
// (freeing GPU/RAM), then reloads the engine.
// ============================================
async function setModel(modelId) {
  const model = getModelById(modelId);
  if (!model) {
    throw new Error(`Unknown model: ${modelId}`);
  }

  // Resolve the PREVIOUS model before saving the new choice — with lazy
  // loading there may be no loaded engine yet, in which case the previous
  // model is the stored/detected selection (its weights may still be cached
  // from an earlier session and must be deleted on switch)
  const previousModelId = currentModelId || await resolveTargetModelId();

  await chrome.storage.local.set({ [MODEL_STORAGE_KEY]: modelId });
  console.log(`[WebLLM] Model selection saved: ${modelId}`);

  if (currentModelId === modelId && isReady) {
    return { changed: false, model };
  }

  await resetEngine();
  await initializeEngine();

  // Delete-on-switch policy: remove the previous model's cached weights
  // so disk holds at most one model. This runs only after the new engine
  // loaded successfully, so a failed download never leaves the user
  // without any cached model.
  if (previousModelId !== modelId) {
    await deletePreviousModelCache(previousModelId);
  }

  return { changed: true, model };
}

// Remove a model's downloaded files (weights, wasm, config) from the
// browser's cache storage. Best-effort: a cleanup failure is logged,
// never surfaced as an error to the user.
async function deletePreviousModelCache(modelId) {
  try {
    if (await webllm.hasModelInCache(modelId)) {
      await webllm.deleteModelAllInfoInCache(modelId);
      console.log(`[WebLLM] Deleted cached weights of previous model: ${modelId}`);
    }
  } catch (error) {
    console.warn(`[WebLLM] Could not delete cache of ${modelId}:`, error.message);
  }
}

// Get the model the running engine was built with (null if not loaded)
function getCurrentModelId() {
  return currentModelId;
}

// Tier ("small" | "medium" | "large") of the model that applies right
// now: the loaded engine's model, or — before the engine exists — the
// resolved selection. Used to key the explanation cache per model tier.
async function getActiveModelTier() {
  if (currentModelId) {
    const model = getModelById(currentModelId);
    return model ? model.tier : "medium";
  }
  const modelId = await resolveTargetModelId();
  const model = getModelById(modelId);
  return model ? model.tier : "medium";
}

// ============================================
// Build the User Prompt (context + style aware)
// The sentence is only for the model's understanding — the reply
// must be a clean, direct explanation of the term.
// `style` comes from explanation-styles.js (depth or follow-up variant).
// ============================================
function buildUserPrompt(term, context, style) {
  const instruction = style.instruction;
  if (context) {
    return `Sentence where the term appears: "${context}"\n\nExplain "${term}" ${instruction}. Use the sentence only to understand what the term means here; write the explanation as a direct definition of the term.`;
  }
  return `Explain "${term}" ${instruction}.`;
}

// ============================================
// Generate Explanation (Non-streaming)
// `style` is optional; defaults to the Quick depth style.
// ============================================
async function generateExplanation(term, context, progressCallback, style) {
  const activeStyle = style || getDepthStyle(DEFAULT_DEPTH);
  try {
    // Initialize engine if not ready
    if (!isReady) {
      await initializeEngine(progressCallback);
    }

    console.log(`[WebLLM] Generating explanation for: "${term}"`);

    // Generate response
    const response = await engine.chat.completions.create({
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: buildUserPrompt(term, context, activeStyle) }
      ],
      temperature: TEMPERATURE,
      max_tokens: activeStyle.maxTokens || MAX_TOKENS,
    });

    // Extract text from response
    if (response.choices && response.choices[0]) {
      const text = response.choices[0].message.content;
      console.log(`[WebLLM] Generated explanation: "${text}"`);
      return text.trim();
    }

    throw new Error("No response from WebLLM");

  } catch (error) {
    console.error("[WebLLM] Error generating explanation:", error);
    throw error;
  }
}

// ============================================
// Generate Explanation with Streaming (Optimized)
// `style` is optional; defaults to the Quick depth style.
// ============================================
async function generateExplanationStreaming(term, context, streamCallback, progressCallback, isCancelledFn, style) {
  const activeStyle = style || getDepthStyle(DEFAULT_DEPTH);
  try {
    // Initialize engine if not ready
    if (!isReady) {
      await initializeEngine(progressCallback);
    }

    // Check if cancelled before starting
    if (isCancelledFn && isCancelledFn()) {
      console.log(`[WebLLM] Request cancelled before generation started for: "${term}"`);
      return "";
    }

    console.log(`[WebLLM] Generating streaming explanation for: "${term}"`);

    // Generate streaming response
    const stream = await engine.chat.completions.create({
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: buildUserPrompt(term, context, activeStyle) }
      ],
      temperature: TEMPERATURE,
      max_tokens: activeStyle.maxTokens || MAX_TOKENS,
      stream: true, // Enable streaming
    });

    let fullText = "";
    let lastUpdateTime = 0;
    let pendingUpdate = false;

    // Process stream chunks with throttling and cancellation checks
    for await (const chunk of stream) {
      // If cancelled, interrupt generation immediately to free GPU/compute
      if (isCancelledFn && isCancelledFn()) {
        console.log(`[WebLLM] Request cancelled, interrupting generation for: "${term}"`);
        try {
          engine.interruptGenerate();
        } catch (interruptError) {
          console.warn("[WebLLM] Failed to interrupt generation:", interruptError);
        }
        return fullText.trim();
      }

      const delta = chunk.choices[0]?.delta?.content || "";
      if (delta) {
        fullText += delta;

        // Throttle updates for smoother display
        const now = Date.now();
        if (now - lastUpdateTime >= STREAM_THROTTLE_MS) {
          if (streamCallback && !isCancelledFn()) {
            streamCallback(fullText);
          }
          lastUpdateTime = now;
          pendingUpdate = false;
        } else {
          pendingUpdate = true;
        }
      }
    }

    // Send final update if there's a pending one
    if (pendingUpdate && streamCallback && (!isCancelledFn || !isCancelledFn())) {
      streamCallback(fullText);
    }

    console.log(`[WebLLM] Streaming complete: "${fullText}"`);
    return fullText.trim();

  } catch (error) {
    console.error("[WebLLM] Error generating streaming explanation:", error);
    throw error;
  }
}

// ============================================
// Check if Engine is Ready
// ============================================
function isEngineReady() {
  return isReady;
}

// ============================================
// Get Initialization Status
// ============================================
function getInitStatus() {
  return {
    isReady,
    isInitializing
  };
}

// ============================================
// Reset Engine (for cleanup/reload)
// ============================================
async function resetEngine() {
  try {
    // Invalidate any in-flight load so it can't publish stale state
    initGeneration++;
    initPromise = null;

    if (engine) {
      console.log("[WebLLM] Resetting engine");
      // Release GPU/RAM held by the loaded weights before dropping
      // our reference, so a model switch doesn't double memory use
      try {
        if (typeof engine.unload === "function") {
          engine.unload();
        }
      } catch (unloadError) {
        console.warn("[WebLLM] Engine unload failed:", unloadError);
      }
      engine = null;
      isReady = false;
      isInitializing = false;
      currentModelId = null;
      console.log("[WebLLM] Engine reset complete");
    }
  } catch (error) {
    console.error("[WebLLM] Error resetting engine:", error);
  }
}

// ============================================
// Exports
// ============================================
export {
  isModelCached,
  initializeEngine,
  generateExplanation,
  generateExplanationStreaming,
  isEngineReady,
  getInitStatus,
  resetEngine,
  setModel,
  getCurrentModelId,
  getActiveModelTier
};
