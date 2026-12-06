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
