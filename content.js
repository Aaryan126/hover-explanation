// ============================================
// WordWise Content Script
// Detects text selection and manages tooltip
// ============================================

console.log("[WordWise Content] Content script loaded");

// ============================================
// Keep-Alive Port Connection
// ============================================
let keepAlivePort = null;

function establishKeepAliveConnection() {
  try {
    // Check if extension context is still valid
    if (!chrome.runtime?.id) {
      console.log('[WordWise Content] Extension context invalidated, cannot establish keep-alive');
      return;
    }

    // Connect to background with keep-alive port
    keepAlivePort = chrome.runtime.connect({ name: 'keepalive' });

    keepAlivePort.onMessage.addListener((message) => {
      if (message.type === 'ping') {
        // Respond to ping to keep connection alive
        console.log('[WordWise Content] Received keep-alive ping');
      }
    });

    keepAlivePort.onDisconnect.addListener(() => {
      console.log('[WordWise Content] Keep-alive port disconnected, reconnecting...');
      // Check if context is still valid before reconnecting
      if (chrome.runtime?.id) {
        setTimeout(establishKeepAliveConnection, 1000);
      } else {
        console.log('[WordWise Content] Extension context invalidated, not reconnecting');
      }
    });

    console.log('[WordWise Content] Keep-alive port established');
  } catch (error) {
    // Check if the error is due to extension context invalidation
    if (error.message && error.message.includes('Extension context invalidated')) {
      console.log('[WordWise Content] Extension context invalidated, please refresh the page');
      return;
    }

    console.error('[WordWise Content] Error establishing keep-alive:', error);
    // Only retry if context is still valid
    if (chrome.runtime?.id) {
      setTimeout(establishKeepAliveConnection, 5000);
    }
  }
}

// Establish connection on load
establishKeepAliveConnection();

// Configuration
const SELECTION_DELAY_MS = 300;
const MIN_WORD_LENGTH = 3;
const MAX_SELECTION_LENGTH = 100; // Limit selection to reasonable length
const MAX_CONTEXT_LENGTH = 300; // Max characters of sentence context sent to the LLM

// State management
let selectionTimeout = null;
let currentSelection = null;
let tooltip = null;
let isTooltipActive = false;
let currentTheme = 'dark'; // 'dark' or 'light'

// Current completed explanation (for the save/"heart" button)
let currentTerm = null;
let currentContext = null;
let currentEntry = null; // { term, explanation, context, saved }

// Last position the tooltip was shown at (fallback anchor when the
// selection is gone, e.g. after clicking a follow-up button)
let lastTooltipPosition = null;

// Whether sentence context is enabled (toggled from the popup)
let contextEnabled = true;

// Timestamp of the last mousedown inside the tooltip (0 if the last
// mousedown was elsewhere). Used to ignore selection changes that
// our own buttons cause.
let lastTooltipMouseDown = 0;

// Default explanation depth for fresh lookups: 'quick' | 'detailed' | 'eli5'
let explanationDepth = 'quick';

// Hostnames where the tooltip is disabled (managed from the popup)
let blockedSites = [];

// Explanation text font size in px (managed from the popup)
let tooltipFontSize = 14;

// Pending requests to prevent spam
let pendingRequests = new Set();

// Track active request to enable cancellation
let activeRequestId = null;

// ============================================
// Initialize Tooltip
// ============================================
function initializeTooltip() {
  if (tooltip) return;

  // Create tooltip container
  tooltip = document.createElement('div');
  tooltip.id = 'wordwise-tooltip';
  tooltip.className = 'wordwise-tooltip-hidden';
  document.body.appendChild(tooltip);

  // Content area for the explanation text
  const content = document.createElement('div');
  content.id = 'wordwise-tooltip-content';
  tooltip.appendChild(content);

  // Follow-up prompts row (Simplify / Example / More detail),
  // shown after an explanation completes
  const followups = document.createElement('div');
  followups.id = 'wordwise-tooltip-followups';
  WordWiseFooter.appendFollowupButtons(followups, handleFollowupClick);
  tooltip.appendChild(followups);

  // Actions row with utility buttons (copy, read aloud) on the left
  // and the save ("bookmark") button on the right, shown after completion
  const actions = document.createElement('div');
  actions.id = 'wordwise-tooltip-actions';

  const utilities = document.createElement('div');
  utilities.className = 'wordwise-utility-group';
  WordWiseFooter.appendUtilityButtons(utilities);
  actions.appendChild(utilities);

  const saveBtn = document.createElement('button');
  saveBtn.id = 'wordwise-save-btn';
  saveBtn.className = 'wordwise-save-btn';
  saveBtn.title = 'Save to Dictionary';
  saveBtn.addEventListener('click', handleSaveClick);
  actions.appendChild(saveBtn);

  tooltip.appendChild(actions);

  // Apply current theme and font size
  applyTheme();
  applyFontSize();

  console.log("[WordWise Content] Tooltip initialized");
}

// ============================================
// Event Listeners
// ============================================
document.addEventListener('mouseup', handleSelection);
document.addEventListener('selectionchange', handleSelectionChange);
document.addEventListener('keydown', handleKeyboardShortcut);

// Track where the last mousedown happened. Clicking the tooltip's own
// buttons collapses (or keeps) the page selection, which fires
// selectionchange — without this guard the tooltip would hide itself
// or re-request the same term mid-speech.
document.addEventListener('mousedown', (event) => {
  lastTooltipMouseDown = event.target.closest('#wordwise-tooltip') ? Date.now() : 0;
});

// Listen for setting changes from storage (when toggled from the popup)
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'local' && changes.tooltipTheme) {
    currentTheme = changes.tooltipTheme.newValue;
    console.log(`[WordWise Content] Theme changed from ${changes.tooltipTheme.oldValue} to: ${currentTheme}`);

    // Apply theme immediately if tooltip exists
    if (tooltip) {
      applyTheme();
      console.log(`[WordWise Content] Theme applied, tooltip classes: ${tooltip.className}`);
    } else {
      console.log(`[WordWise Content] Tooltip doesn't exist yet, will apply on creation`);
    }
  }

  if (namespace === 'local' && changes.explanationDepth) {
    explanationDepth = changes.explanationDepth.newValue || 'quick';
    console.log(`[WordWise Content] Explanation depth changed to: ${explanationDepth}`);
  }

  if (namespace === 'local' && changes.blockedSites) {
    blockedSites = Array.isArray(changes.blockedSites.newValue) ? changes.blockedSites.newValue : [];
    console.log(`[WordWise Content] Blocked sites updated: ${blockedSites.length} entries`);
  }

  if (namespace === 'local' && changes.tooltipFontSize) {
    tooltipFontSize = changes.tooltipFontSize.newValue || 14;
    applyFontSize();
    console.log(`[WordWise Content] Font size changed to: ${tooltipFontSize}px`);
  }
});

// ============================================
// Load Initial Settings from Storage
// ============================================
chrome.storage.local.get(['tooltipTheme', 'explanationDepth', 'blockedSites', 'tooltipFontSize'], (result) => {
  if (result.tooltipTheme) {
    currentTheme = result.tooltipTheme;
    console.log(`[WordWise Content] Loaded theme: ${currentTheme}`);
  } else {
    // If no theme is stored, save the default theme
    chrome.storage.local.set({ tooltipTheme: currentTheme });
    console.log(`[WordWise Content] Initialized theme to default: ${currentTheme}`);
  }

  if (result.explanationDepth) {
    explanationDepth = result.explanationDepth;
  }
  if (Array.isArray(result.blockedSites)) {
    blockedSites = result.blockedSites;
  }
  if (result.tooltipFontSize) {
    tooltipFontSize = result.tooltipFontSize;
  }
  // Apply size to the tooltip if it already exists
  applyFontSize();
});

// Apply the configured font size to the tooltip
function applyFontSize() {
  if (tooltip) {
    tooltip.style.fontSize = tooltipFontSize + 'px';
  }
}

// ============================================
// Keyboard Shortcut Handler (Alt+T to toggle theme)
// ============================================
function handleKeyboardShortcut(event) {
  // Alt+T to toggle theme
  if (event.altKey && event.key.toLowerCase() === 't') {
    event.preventDefault();
    toggleTheme();
  }
}

// ============================================
// Toggle Theme
// ============================================
function toggleTheme() {
  currentTheme = currentTheme === 'dark' ? 'light' : 'dark';

  // Save to storage
  chrome.storage.local.set({ tooltipTheme: currentTheme });

  // Update tooltip if it exists
  if (tooltip) {
    applyTheme();
  }

  console.log(`[WordWise Content] Theme toggled to: ${currentTheme}`);

  // Show brief notification
  if (tooltip && isTooltipActive) {
    const contentEl = document.getElementById('wordwise-tooltip-content');
    const currentHTML = contentEl.innerHTML;
    contentEl.innerHTML = parseMarkdown(`Theme: ${currentTheme === 'dark' ? 'Dark' : 'Light'}`);
    setTimeout(() => {
      contentEl.innerHTML = currentHTML;
    }, 800);
  }
}

// ============================================
// Apply Theme to Tooltip
// ============================================
function applyTheme() {
  if (!tooltip) {
    console.log('[WordWise Content] Cannot apply theme - tooltip does not exist');
    return;
  }

  console.log(`[WordWise Content] Applying theme: ${currentTheme}`);
  console.log(`[WordWise Content] Tooltip classes before: ${tooltip.className}`);

  if (currentTheme === 'light') {
    tooltip.classList.add('wordwise-light-theme');
  } else {
    tooltip.classList.remove('wordwise-light-theme');
  }

  console.log(`[WordWise Content] Tooltip classes after: ${tooltip.className}`);
}

// ============================================
// Selection Change Handler
// ============================================
function handleSelectionChange() {
  // Clear any existing timeout
  clearTimeout(selectionTimeout);

  // Set new selection timeout
  selectionTimeout = setTimeout(() => {
    processSelection();
  }, SELECTION_DELAY_MS);
}

// ============================================
// Mouse Up Handler (for immediate processing)
// ============================================
function handleSelection(event) {
  // Don't process if clicking inside tooltip
  if (event.target.closest('#wordwise-tooltip')) {
    return;
  }

  // Clear timeout and process immediately on mouseup
  clearTimeout(selectionTimeout);
  processSelection(event);
}

// ============================================
// Process Selection
// ============================================
function processSelection(event) {
  // Ignore selection changes triggered by interacting with the tooltip
  // itself (the flag resets on the next mousedown outside the tooltip)
  if (Date.now() - lastTooltipMouseDown < 1000) {
    console.log('[WordWise Content] Ignoring selection change caused by tooltip interaction');
    return;
  }

  const selection = window.getSelection();
  const selectedText = selection.toString().trim();

  // Hide tooltip if no selection
  if (!selectedText) {
    // But keep it if the click landed inside the tooltip itself
    // (e.g. pressing the copy/speak/save buttons collapses the
    // selection, which fires selectionchange)
    if (!isSelectionInsideTooltip(selection)) {
      hideTooltip();
    }
    return;
  }

  // Validate selection length
  if (selectedText.length < MIN_WORD_LENGTH) {
    console.log(`[WordWise Content] Selection too short: "${selectedText}"`);
    return;
  }

  if (selectedText.length > MAX_SELECTION_LENGTH) {
    console.log(`[WordWise Content] Selection too long (${selectedText.length} chars)`);
    showTooltip("Selection too long. Please select fewer words.", getSelectionPosition());
    return;
  }

  // Clean the selected text (remove extra whitespace, newlines)
  const cleanedText = selectedText.replace(/\s+/g, ' ').trim();

  // Always process new selection (even if same text) to cancel any active stream
  handleTextSelection(cleanedText, selection);
}

// True when the current (collapsed) selection sits inside the tooltip,
// meaning the user just clicked one of the tooltip's own buttons
function isSelectionInsideTooltip(selection) {
  if (!tooltip || !selection || !selection.rangeCount) return false;
  const node = selection.anchorNode;
  return !!(node && (node === tooltip || tooltip.contains(node)));
}

// ============================================
// Get Selection Position
// ============================================
function getSelectionPosition() {
  const selection = window.getSelection();

  if (!selection.rangeCount) {
    return { x: 0, y: 0 };
  }

  const range = selection.getRangeAt(0);
  const rect = range.getBoundingClientRect();

  return {
    x: rect.left + (rect.width / 2),
    y: rect.bottom
  };
}

// ============================================
// Parse Markdown to HTML
// ============================================
function parseMarkdown(text) {
  if (!text) return '';

  let html = text;

  // Escape HTML to prevent XSS
  html = html
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

  // Convert **bold** to <strong>
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

  // Convert *italic* to <em>
  html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');

  // Convert `code` to <code>
  html = html.replace(/`(.+?)`/g, '<code>$1</code>');

  // Convert line breaks to <br>
  html = html.replace(/\n/g, '<br>');

  return html;
}

// ============================================
// Get Sentence Context for the Selection
// Extracts the sentence containing the selection so the LLM
// can resolve pronouns/ambiguity (e.g. "this" -> "qwen3")
// ============================================
function getSentenceContext(selection) {
  try {
    if (!selection.rangeCount) return "";

    const range = selection.getRangeAt(0);
    const node = range.startContainer;
    const text = node.textContent || "";
    if (!text.trim()) return "";

    const selectedText = selection.toString().trim();
    const offset = node.nodeType === Node.TEXT_NODE ? range.startOffset : 0;

    // Take a window of text around the selection start
    const WINDOW = 200;
    const from = Math.max(0, offset - WINDOW);
    const to = Math.min(text.length, offset + WINDOW);
    const chunk = text.slice(from, to);
    const rel = offset - from;

    // Walk back to the start of the sentence
    let start = 0;
    for (let i = rel - 1; i >= 0; i--) {
      if (/[.!?]/.test(chunk[i])) {
        start = i + 1;
        break;
      }
    }

    // Walk forward to the end of the sentence (past the selection)
    let end = chunk.length;
    const afterSelection = chunk.slice(rel + selectedText.length);
    const terminator = /[.!?]/.exec(afterSelection);
    if (terminator) {
      end = rel + selectedText.length + terminator.index + 1;
    }

    const sentence = chunk.slice(start, end).replace(/\s+/g, " ").trim();
    return sentence.length > MAX_CONTEXT_LENGTH
      ? sentence.slice(0, MAX_CONTEXT_LENGTH)
      : sentence;
  } catch (error) {
    console.warn("[WordWise Content] Failed to extract sentence context:", error);
    return "";
  }
}

// ============================================
// Handle Text Selection (with Streaming)
// ============================================
async function handleTextSelection(text, selection) {
  console.log(`[WordWise Content] Selected text: "${text}"`);

  // Check if extension context is valid FIRST
  if (!chrome.runtime?.id) {
    console.error('[WordWise Content] Extension context invalidated. Please refresh the page.');
    initializeTooltip();
    showTooltip("Extension reloaded. Please refresh this page (F5).", getSelectionPosition());
    return;
  }

  // Check if service is enabled (and the sentence-context setting)
  try {
    const serviceState = await chrome.storage.local.get(['serviceEnabled', 'contextEnabled']);
    const serviceEnabled = serviceState.serviceEnabled !== undefined ? serviceState.serviceEnabled : true;
    contextEnabled = serviceState.contextEnabled !== undefined ? serviceState.contextEnabled : true;

    if (!serviceEnabled) {
      console.log(`[WordWise Content] Service is disabled, ignoring selection`);
      return;
    }

    // Skip blacklisted sites (managed from the popup's "On This Site" toggle)
    if (blockedSites.includes(location.hostname)) {
      console.log(`[WordWise Content] Site "${location.hostname}" is blacklisted, ignoring selection`);
      return;
    }
  } catch (error) {
    console.error('[WordWise Content] Failed to check service state:', error);
    if (error.message && error.message.includes('Extension context invalidated')) {
      initializeTooltip();
      showTooltip("Extension reloaded. Please refresh this page (F5).", getSelectionPosition());
      return;
    }
  }

  // Generate unique request ID
  const requestId = Date.now() + '_' + Math.random().toString(36).substr(2, 9);

  // Cancel any active request by updating the active request ID
  if (activeRequestId) {
    console.log(`[WordWise Content] Cancelling previous request: ${activeRequestId}`);
  }
  activeRequestId = requestId;

  // Clear pending requests for previous term
  pendingRequests.clear();

  // Initialize tooltip if needed
  initializeTooltip();

  // Get selection position
  const position = getSelectionPosition();

  // Show loading state
  showTooltip("Loading...", position);

  // Mark as pending
  pendingRequests.add(text.toLowerCase());
  currentSelection = text.toLowerCase();
  currentTerm = text;
  currentContext = contextEnabled ? getSentenceContext(selection) : "";

  // Reset save state for the new selection
  currentEntry = null;
  hideSaveActions();

  try {
    // Double-check extension context before sending
    if (!chrome.runtime?.id) {
      throw new Error("Extension context invalidated");
    }

    // Request streaming explanation from background script with request ID
    chrome.runtime.sendMessage({
      action: "getExplanationStreaming",
      term: text,
      context: currentContext,
      requestId: requestId,
      depth: explanationDepth
    });

    console.log(`[WordWise Content] Streaming request sent for: "${text}" (context: "${currentContext}") (ID: ${requestId})`);

  } catch (error) {
    console.error(`[WordWise Content] Failed to request streaming explanation:`, error);

    // Only clear if this is still the active request
    if (activeRequestId === requestId) {
      pendingRequests.delete(text.toLowerCase());
    }

    // Check if extension context was invalidated
    if (error.message && error.message.includes("Extension context invalidated")) {
      updateTooltip("Extension reloaded. Please refresh this page (F5).");
    } else {
      updateTooltip("Failed to load explanation");
    }
  }
}

// ============================================
// Message Listener for Streaming Responses
// ============================================
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  // Report the current site to the popup (for the per-site toggle)
  if (request.action === "getSiteInfo") {
    sendResponse({ hostname: location.hostname });
    return false; // Synchronous response
  }

  // Ignore messages from outdated requests
  if (request.requestId && request.requestId !== activeRequestId) {
    console.log(`[WordWise Content] Ignoring outdated response (ID: ${request.requestId}, current: ${activeRequestId})`);
    return;
  }

  if (request.action === "streamChunk") {
    // Only update if this is still the active request
    if (request.requestId === activeRequestId) {
      if (tooltip) {
        tooltip.classList.add('wordwise-streaming');
      }
      updateTooltip(request.text);
      console.log(`[WordWise Content] Stream chunk received: ${request.text.length} chars (ID: ${request.requestId})`);
    }
  }

  if (request.action === "streamComplete") {
    // Only complete if this is still the active request
    if (request.requestId === activeRequestId) {
      if (tooltip) {
        tooltip.classList.remove('wordwise-streaming');
      }
      updateTooltip(request.explanation);
      pendingRequests.delete(currentSelection);

      // Show the footer with the correct initial state
      currentEntry = {
        term: currentTerm,
        explanation: request.explanation,
        context: currentContext || "",
        saved: request.saved || false
      };
      WordWiseFooter.setExplanation(request.explanation);
      showSaveActions();
      updateSaveButton();

      const cacheStatus = request.cached ? " (cached)" : "";
      console.log(`[WordWise Content] Stream complete${cacheStatus} (ID: ${request.requestId})`);
    }
  }

  if (request.action === "streamError") {
    // Only show error if this is still the active request
    if (request.requestId === activeRequestId) {
      if (tooltip) {
        tooltip.classList.remove('wordwise-streaming');
      }
      updateTooltip(`Error: ${request.error}`);
      pendingRequests.delete(currentSelection);
      console.error(`[WordWise Content] Stream error (ID: ${request.requestId}):`, request.error);
    }
  }
});

// Bookmark icons (Lucide-style, inherit color from the button)
const BOOKMARK_OUTLINE_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>';

const BOOKMARK_FILLED_SVG =
  '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>';

// ============================================
// Save ("Bookmark") Button Handling
// ============================================

// Write parsed markdown into the tooltip's content area
function setTooltipContent(text) {
  const contentEl = document.getElementById('wordwise-tooltip-content');
  if (contentEl) {
    contentEl.innerHTML = parseMarkdown(text);
  }
}

function showSaveActions() {
  setFooterVisible(true);
}

function hideSaveActions() {
  setFooterVisible(false);
  // Stop any ongoing read-aloud when the footer hides
  WordWiseFooter.stopSpeech();
}

// Show/hide both footer rows (utility actions + follow-up prompts)
function setFooterVisible(visible) {
  ['wordwise-tooltip-actions', 'wordwise-tooltip-followups'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      el.classList.toggle('wordwise-footer-visible', visible);
    }
  });
}

function updateSaveButton() {
  const btn = document.getElementById('wordwise-save-btn');
  if (!btn || !currentEntry) return;
  btn.innerHTML = currentEntry.saved
    ? BOOKMARK_FILLED_SVG + '<span>Saved</span>'
    : BOOKMARK_OUTLINE_SVG + '<span>Save</span>';
}

async function handleSaveClick(event) {
  event.stopPropagation();
  if (!currentEntry) return;

  try {
    const response = await chrome.runtime.sendMessage({
      action: "toggleSaveTerm",
      entry: {
        term: currentEntry.term,
        explanation: currentEntry.explanation,
        context: currentEntry.context,
        url: location.href,
        title: document.title,
        timestamp: Date.now()
      }
    });

    if (response && typeof response.saved === 'boolean') {
      currentEntry.saved = response.saved;
      updateSaveButton();
      console.log(`[WordWise Content] Save toggled: ${response.saved ? 'saved' : 'removed'}`);
    }
  } catch (error) {
    console.error('[WordWise Content] Failed to toggle save:', error);
  }
}

// ============================================
// Follow-up Prompt Handling
// Re-requests the current term with a follow-up style
// (simplify / example / more) as a fresh streamed explanation
// ============================================
function handleFollowupClick(followupId) {
  if (!currentTerm) return;

  // Check if extension context is still valid
  if (!chrome.runtime?.id) {
    console.error('[WordWise Content] Extension context invalidated. Please refresh the page.');
    return;
  }

  const requestId = Date.now() + '_' + Math.random().toString(36).substr(2, 9);
  activeRequestId = requestId;
  pendingRequests.clear();

  // Hide the footer while the follow-up streams
  hideSaveActions();
  currentEntry = null;

  // Show loading state and position the tooltip
  showTooltip("Loading...", getTooltipAnchorPosition());

  try {
    chrome.runtime.sendMessage({
      action: "getExplanationStreaming",
      term: currentTerm,
      context: currentContext,
      requestId: requestId,
      depth: explanationDepth,
      followup: followupId
    });
    console.log(`[WordWise Content] Follow-up request sent: "${followupId}" for "${currentTerm}" (ID: ${requestId})`);
  } catch (error) {
    console.error(`[WordWise Content] Failed to request follow-up:`, error);
    updateTooltip("Failed to load explanation");
  }
}

// ============================================
// Tooltip Display Functions
// ============================================

function showTooltip(text, position) {
  if (!tooltip) return;

  // Parse markdown and set as HTML
  setTooltipContent(text);

  // Remove hidden class and add visible class, preserving theme class
  tooltip.classList.remove('wordwise-tooltip-hidden');
  tooltip.classList.add('wordwise-tooltip-visible');

  positionTooltip(position);
  isTooltipActive = true;
  lastTooltipPosition = position;

  console.log(`[WordWise Content] Tooltip shown at (${position.x}, ${position.y})`);
}

function updateTooltip(text) {
  if (!tooltip) return;

  // Parse markdown and set as HTML
  setTooltipContent(text);

  // Re-position in case content size changed
  const position = getTooltipAnchorPosition();
  positionTooltip(position);

  console.log(`[WordWise Content] Tooltip updated`);
}

// Preferred anchor: the live selection; fall back to the last tooltip
// position (e.g. when a follow-up click clears the selection)
function getTooltipAnchorPosition() {
  const selection = window.getSelection();
  if (selection && selection.rangeCount > 0 && selection.toString().trim()) {
    return getSelectionPosition();
  }
  return lastTooltipPosition || getSelectionPosition();
}

function hideTooltip() {
  if (!tooltip) return;

  // Remove visible class and add hidden class, preserving theme class
  tooltip.classList.remove('wordwise-tooltip-visible');
  tooltip.classList.add('wordwise-tooltip-hidden');

  isTooltipActive = false;
  currentSelection = null;
  hideSaveActions();

  console.log(`[WordWise Content] Tooltip hidden`);
}

function positionTooltip(position) {
  if (!tooltip) return;

  const offset = 10;
  const scrollX = window.scrollX || window.pageXOffset;
  const scrollY = window.scrollY || window.pageYOffset;

  let left = position.x + scrollX;
  let top = position.y + scrollY + offset;

  // Get tooltip dimensions
  const tooltipRect = tooltip.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;

  // Center tooltip horizontally on selection
  left = left - (tooltipRect.width / 2);

  // Adjust if tooltip goes off-screen (right edge)
  if (left + tooltipRect.width > scrollX + viewportWidth) {
    left = scrollX + viewportWidth - tooltipRect.width - offset;
  }

  // Adjust if tooltip goes off-screen (left edge)
  if (left < scrollX) {
    left = scrollX + offset;
  }

  // Adjust if tooltip goes off-screen (bottom edge)
  if (position.y + tooltipRect.height + offset > viewportHeight) {
    top = position.y + scrollY - tooltipRect.height - offset;
  }

  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
}

// ============================================
// Cleanup on unload
// ============================================
window.addEventListener('beforeunload', () => {
  if (tooltip && tooltip.parentNode) {
    tooltip.parentNode.removeChild(tooltip);
  }
});

console.log("[WordWise Content] Selection event listeners registered");
