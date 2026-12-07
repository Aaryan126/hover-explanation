// ============================================
// WordWise Popup Script - Minimal UI
// Manages popup UI and interactions
// ============================================

console.log("[WordWise Popup] Popup script loaded");

// DOM elements
const cachedCountEl = document.getElementById('cached-count');
const cacheSizeEl = document.getElementById('cache-size');
const savedCountNumEl = document.getElementById('saved-count-num');
const openDictionaryCard = document.getElementById('open-dictionary-card');
const modelStatusEl = document.getElementById('model-status');
const clearCacheBtn = document.getElementById('clear-cache');
const themeToggle = document.getElementById('theme-toggle');
const serviceToggle = document.getElementById('service-toggle');
const contextToggle = document.getElementById('context-toggle');
const depthPicker = document.getElementById('depth-picker');
const sizeSlider = document.getElementById('size-slider');
const sizeValueEl = document.getElementById('size-value');
const speedSlider = document.getElementById('speed-slider');
const speedValueEl = document.getElementById('speed-value');
const siteRow = document.getElementById('site-row');
const siteHostnameEl = document.getElementById('site-hostname');
const siteToggle = document.getElementById('site-toggle');

// Hostname of the active tab's site (null if unavailable)
let currentSiteHostname = null;

// ============================================
// Initialize Popup
// ============================================
document.addEventListener('DOMContentLoaded', () => {
  console.log("[WordWise Popup] DOM loaded, initializing...");
  loadCacheStats();
  loadSavedCount();
  loadCurrentTheme();
  loadServiceState();
  loadContextState();
  loadDepthState();
  loadFontSizeState();
  loadSpeechSpeedState();
  loadSiteState();
  loadModelStatus();

  // Poll model status every 2 seconds while loading
  setInterval(loadModelStatus, 2000);
});

// ============================================
// Event Listeners
// ============================================
clearCacheBtn.addEventListener('click', () => {
  console.log("[WordWise Popup] Clear cache clicked");
  clearCache();
});

openDictionaryCard.addEventListener('click', () => {
  console.log("[WordWise Popup] Opening dictionary page");
  chrome.tabs.create({ url: chrome.runtime.getURL('dictionary/dictionary.html') });
});

themeToggle.addEventListener('click', () => {
  console.log("[WordWise Popup] Theme toggle clicked");
  toggleTheme();
});

serviceToggle.addEventListener('click', () => {
  console.log("[WordWise Popup] Service toggle clicked");
  toggleService();
});

contextToggle.addEventListener('click', () => {
  console.log("[WordWise Popup] Context toggle clicked");
  toggleContext();
});

depthPicker.addEventListener('click', (event) => {
  const btn = event.target.closest('.depth-btn');
  if (btn) {
    console.log(`[WordWise Popup] Depth button clicked: ${btn.dataset.depth}`);
    setDepth(btn.dataset.depth);
  }
});

sizeSlider.addEventListener('input', () => {
  const size = parseInt(sizeSlider.value, 10);
  console.log(`[WordWise Popup] Size slider changed: ${size}px`);
  setFontSize(size);
});

speedSlider.addEventListener('input', () => {
  const rate = parseFloat(speedSlider.value);
  console.log(`[WordWise Popup] Speech speed changed: ${rate}x`);
  setSpeechSpeed(rate);
});

siteToggle.addEventListener('click', () => {
  console.log("[WordWise Popup] Site toggle clicked");
  toggleSite();
});

// ============================================
// Load Cache Statistics
// ============================================
async function loadCacheStats() {
  try {
    setLoading(true);

    const response = await chrome.runtime.sendMessage({
      action: "getCacheStats"
    });

    if (response.success) {
      const stats = response.stats;
      cachedCountEl.textContent = stats.totalCached;

      // Calculate approximate storage size
      const approxSize = calculateStorageSize(stats.totalCached);
      cacheSizeEl.textContent = approxSize;

      console.log("[WordWise Popup] Cache stats loaded:", stats);
    } else {
      console.error("[WordWise Popup] Error loading stats:", response.error);
    }

  } catch (error) {
    console.error("[WordWise Popup] Error loading cache stats:", error);
  } finally {
    setLoading(false);
  }
}

// ============================================
// Load Saved Terms Count
// ============================================
async function loadSavedCount() {
  try {
    const response = await chrome.runtime.sendMessage({ action: "getSavedTerms" });
    if (response && response.success) {
      savedCountNumEl.textContent = response.entries.length;
    }
  } catch (error) {
    console.error("[WordWise Popup] Error loading saved count:", error);
  }
}

// ============================================
// Clear Cache
// ============================================
async function clearCache() {
  if (!confirm("Clear all cached explanations?")) {
    return;
  }

  try {
    setLoading(true);

    const response = await chrome.runtime.sendMessage({
      action: "clearCache"
    });

    if (response.success) {
      console.log(`[WordWise Popup] Cleared ${response.cleared} items`);

      // Refresh stats after clearing
      setTimeout(() => {
        loadCacheStats();
      }, 300);
    } else {
      console.error("[WordWise Popup] Error clearing cache:", response.error);
    }

  } catch (error) {
    console.error("[WordWise Popup] Error clearing cache:", error);
  } finally {
    setLoading(false);
  }
}

// ============================================
// UI Helper Functions
// ============================================

function setLoading(isLoading) {
  const container = document.querySelector('.container');
  if (isLoading) {
    container.classList.add('loading');
  } else {
    container.classList.remove('loading');
  }
}

function calculateStorageSize(itemCount) {
  // Rough estimate: each cached item is ~200-400 bytes
  const avgBytesPerItem = 300;
  const totalBytes = itemCount * avgBytesPerItem;

  if (totalBytes < 1024) {
    return `${totalBytes} B`;
  } else if (totalBytes < 1024 * 1024) {
    return `${(totalBytes / 1024).toFixed(1)} KB`;
  } else {
    return `${(totalBytes / (1024 * 1024)).toFixed(1)} MB`;
  }
}

// ============================================
// Theme Management
// ============================================

async function loadCurrentTheme() {
  try {
    const result = await chrome.storage.local.get(['tooltipTheme']);
    const theme = result.tooltipTheme || 'light';
    applyTheme(theme);
  } catch (error) {
    console.error("[WordWise Popup] Error loading theme:", error);
  }
}

async function toggleTheme() {
  try {
    const result = await chrome.storage.local.get(['tooltipTheme']);
    const currentTheme = result.tooltipTheme || 'light';
    const newTheme = currentTheme === 'dark' ? 'light' : 'dark';

    await chrome.storage.local.set({ tooltipTheme: newTheme });
    applyTheme(newTheme);

    console.log(`[WordWise Popup] Theme toggled to: ${newTheme}`);
  } catch (error) {
    console.error("[WordWise Popup] Error toggling theme:", error);
  }
}

function applyTheme(theme) {
  const body = document.body;
  const toggle = document.getElementById('theme-toggle');

  if (theme === 'dark') {
    body.classList.add('dark');
    toggle.classList.add('active');
  } else {
    body.classList.remove('dark');
    toggle.classList.remove('active');
  }
}

// ============================================
// Service State Management
// ============================================

async function loadServiceState() {
  try {
    const result = await chrome.storage.local.get(['serviceEnabled']);
    const serviceEnabled = result.serviceEnabled !== undefined ? result.serviceEnabled : true;
    applyServiceState(serviceEnabled);
  } catch (error) {
    console.error("[WordWise Popup] Error loading service state:", error);
  }
}

async function toggleService() {
  try {
    const result = await chrome.storage.local.get(['serviceEnabled']);
    const currentState = result.serviceEnabled !== undefined ? result.serviceEnabled : true;
    const newState = !currentState;

    await chrome.storage.local.set({ serviceEnabled: newState });
    applyServiceState(newState);

    console.log(`[WordWise Popup] Service ${newState ? 'enabled' : 'disabled'}`);
  } catch (error) {
    console.error("[WordWise Popup] Error toggling service:", error);
  }
}

function applyServiceState(enabled) {
  const toggle = document.getElementById('service-toggle');

  if (enabled) {
    toggle.classList.add('active');
  } else {
    toggle.classList.remove('active');
  }
}

// ============================================
// Sentence Context State Management
// ============================================

async function loadContextState() {
  try {
    const result = await chrome.storage.local.get(['contextEnabled']);
    const contextEnabled = result.contextEnabled !== undefined ? result.contextEnabled : true;
    applyContextState(contextEnabled);
  } catch (error) {
    console.error("[WordWise Popup] Error loading context state:", error);
  }
}

async function toggleContext() {
  try {
    const result = await chrome.storage.local.get(['contextEnabled']);
    const currentState = result.contextEnabled !== undefined ? result.contextEnabled : true;
    const newState = !currentState;

    await chrome.storage.local.set({ contextEnabled: newState });
    applyContextState(newState);

    console.log(`[WordWise Popup] Sentence context ${newState ? 'enabled' : 'disabled'}`);
  } catch (error) {
    console.error("[WordWise Popup] Error toggling context:", error);
  }
}

function applyContextState(enabled) {
  if (enabled) {
    contextToggle.classList.add('active');
  } else {
    contextToggle.classList.remove('active');
  }
}

// ============================================
// Explanation Depth Management
// Default depth for fresh explanations: quick | detailed | eli5
// ============================================

async function loadDepthState() {
  try {
    const result = await chrome.storage.local.get(['explanationDepth']);
    applyDepthState(result.explanationDepth || 'quick');
  } catch (error) {
    console.error("[WordWise Popup] Error loading depth state:", error);
  }
}

async function setDepth(depth) {
  try {
    await chrome.storage.local.set({ explanationDepth: depth });
    applyDepthState(depth);
    console.log(`[WordWise Popup] Explanation depth set to: ${depth}`);
  } catch (error) {
    console.error("[WordWise Popup] Error setting depth:", error);
  }
}

function applyDepthState(depth) {
  depthPicker.querySelectorAll('.depth-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.depth === depth);
  });
}

// ============================================
// Tooltip Font Size Management
// Slider from 11px to 19px; applies to the explanation text
// ============================================

async function loadFontSizeState() {
  try {
    const result = await chrome.storage.local.get(['tooltipFontSize']);
    applyFontSizeState(result.tooltipFontSize || 14);
  } catch (error) {
    console.error("[WordWise Popup] Error loading font size state:", error);
  }
}

async function setFontSize(size) {
  try {
    await chrome.storage.local.set({ tooltipFontSize: size });
    applyFontSizeState(size);
    console.log(`[WordWise Popup] Tooltip font size set to: ${size}px`);
  } catch (error) {
    console.error("[WordWise Popup] Error setting font size:", error);
  }
}

function applyFontSizeState(size) {
  sizeSlider.value = size;
  sizeValueEl.textContent = size + 'px';
}

// ============================================
// Speech Speed Management
// Rate applied to Read Aloud: 0.6x - 1.6x
// ============================================

async function loadSpeechSpeedState() {
  try {
    const result = await chrome.storage.local.get(['ttsRate']);
    applySpeechSpeedState(typeof result.ttsRate === 'number' ? result.ttsRate : 1);
  } catch (error) {
    console.error("[WordWise Popup] Error loading speech speed state:", error);
  }
}

async function setSpeechSpeed(rate) {
  try {
    await chrome.storage.local.set({ ttsRate: rate });
    applySpeechSpeedState(rate);
  } catch (error) {
    console.error("[WordWise Popup] Error saving speech speed:", error);
  }
}

function applySpeechSpeedState(rate) {
  speedSlider.value = rate;
  speedValueEl.textContent = rate.toFixed(1) + 'x';
}

// ============================================
// Per-Site Blacklist Management
// The toggle controls whether WordWise is enabled on the
// active tab's site. Hostname comes from the content script,
// so no extra permissions are needed.
// ============================================

async function loadSiteState() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id) {
      return;
    }

    // Ask the content script for the site hostname (fails on
    // chrome:// pages and other pages it can't run on)
    let hostname = null;
    try {
      const response = await chrome.tabs.sendMessage(tab.id, { action: 'getSiteInfo' });
      hostname = response && response.hostname;
    } catch (error) {
      console.log("[WordWise Popup] No content script on this page, hiding site toggle");
    }

    if (!hostname) {
      return;
    }

    currentSiteHostname = hostname;
    siteHostnameEl.textContent = hostname;
    siteHostnameEl.title = hostname;
    siteRow.style.display = '';

    const result = await chrome.storage.local.get(['blockedSites']);
    const blockedSites = Array.isArray(result.blockedSites) ? result.blockedSites : [];
    applySiteState(!blockedSites.includes(hostname));
  } catch (error) {
    console.error("[WordWise Popup] Error loading site state:", error);
  }
}

async function toggleSite() {
  if (!currentSiteHostname) return;

  try {
    const result = await chrome.storage.local.get(['blockedSites']);
    const blockedSites = Array.isArray(result.blockedSites) ? result.blockedSites : [];
    const isBlocked = blockedSites.includes(currentSiteHostname);

    const nextSites = isBlocked
      ? blockedSites.filter((hostname) => hostname !== currentSiteHostname)
      : [...blockedSites, currentSiteHostname];

    await chrome.storage.local.set({ blockedSites: nextSites });
    applySiteState(isBlocked); // After toggling, enabled = was blocked

    console.log(`[WordWise Popup] Site ${currentSiteHostname} ${isBlocked ? 'enabled' : 'blocked'}`);
  } catch (error) {
    console.error("[WordWise Popup] Error toggling site:", error);
  }
}

function applySiteState(enabled) {
  if (enabled) {
    siteToggle.classList.add('active');
  } else {
    siteToggle.classList.remove('active');
  }
}

// ============================================
// Model Status Management
// ============================================

async function loadModelStatus() {
  try {
    const response = await chrome.runtime.sendMessage({
      action: "getWebLLMStatus"
    });

    if (response && response.success) {
      const status = response.status;

      if (status.isReady) {
        modelStatusEl.textContent = "✓ Ready";
        modelStatusEl.style.color = "#00aa00";
      } else if (status.isInitializing) {
        modelStatusEl.textContent = "Loading...";
        modelStatusEl.style.color = "#ff9900";
      } else {
        modelStatusEl.textContent = "Not Loaded";
        modelStatusEl.style.color = "#666666";
      }

      console.log("[WordWise Popup] Model status:", status);
    } else {
      modelStatusEl.textContent = "Unknown";
      modelStatusEl.style.color = "#cc0000";
    }
  } catch (error) {
    console.error("[WordWise Popup] Error loading model status:", error);
    modelStatusEl.textContent = "Error";
    modelStatusEl.style.color = "#cc0000";
  }
}

console.log("[WordWise Popup] Event listeners registered");
