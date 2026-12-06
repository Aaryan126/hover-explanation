// ============================================
// WordWise Dictionary Page Script
// Lists, searches, deletes and exports saved terms
// ============================================

console.log("[WordWise Dictionary] Page script loaded");

// State
let savedEntries = [];
let searchQuery = "";

// DOM elements
const entriesEl = document.getElementById('entries');
const emptyStateEl = document.getElementById('empty-state');
const entryCountEl = document.getElementById('entry-count');
const searchEl = document.getElementById('search');
const exportDocBtn = document.getElementById('export-doc');
const exportTxtBtn = document.getElementById('export-txt');

// ============================================
// Initialize
// ============================================
document.addEventListener('DOMContentLoaded', () => {
  loadTheme();
  loadEntries();
});

searchEl.addEventListener('input', () => {
  searchQuery = searchEl.value.trim().toLowerCase();
  renderEntries();
});

exportDocBtn.addEventListener('click', () => exportDictionary('doc'));
exportTxtBtn.addEventListener('click', () => exportDictionary('txt'));

// ============================================
// Data Loading
// ============================================
async function loadEntries() {
  try {
    const response = await chrome.runtime.sendMessage({ action: "getSavedTerms" });
    if (response && response.success) {
      savedEntries = response.entries;
      renderEntries();
    }
  } catch (error) {
    console.error("[WordWise Dictionary] Failed to load entries:", error);
  }
}

// ============================================
// Rendering
// ============================================
function renderEntries() {
  const filtered = filterEntries();
  entriesEl.innerHTML = "";

  entryCountEl.textContent = `${savedEntries.length} saved term${savedEntries.length === 1 ? '' : 's'}`;
  emptyStateEl.classList.toggle('hidden', savedEntries.length > 0);

  if (savedEntries.length > 0 && filtered.length === 0) {
    entriesEl.innerHTML = `<p class="subtitle">No matches for "${escapeHtml(searchQuery)}"</p>`;
    return;
  }

  for (const entry of filtered) {
    entriesEl.appendChild(renderEntry(entry));
  }
}

function filterEntries() {
  if (!searchQuery) return savedEntries;
  return savedEntries.filter((entry) =>
    entry.term.toLowerCase().includes(searchQuery) ||
    (entry.explanation || "").toLowerCase().includes(searchQuery)
  );
}

function renderEntry(entry) {
  const card = document.createElement('div');
  card.className = 'entry-card';

  const header = document.createElement('div');
  header.className = 'entry-header';

  const term = document.createElement('div');
  term.className = 'entry-term';
  term.textContent = entry.term;

  const del = document.createElement('button');
  del.className = 'entry-delete';
  del.title = 'Remove';
  del.textContent = '✕';
  del.addEventListener('click', () => removeEntry(entry.id));

  header.appendChild(term);
  header.appendChild(del);
  card.appendChild(header);

  const explanation = document.createElement('p');
  explanation.className = 'entry-explanation';
  explanation.textContent = entry.explanation;
  card.appendChild(explanation);

  if (entry.context) {
    const context = document.createElement('p');
    context.className = 'entry-context';
    context.textContent = `"${entry.context}"`;
    card.appendChild(context);
  }

  const meta = document.createElement('div');
  meta.className = 'entry-meta';
  meta.appendChild(buildMetaSpan(formatDate(entry.timestamp)));

  card.appendChild(meta);
  return card;
}

function buildMetaSpan(text) {
  const span = document.createElement('span');
  span.textContent = text;
  return span;
}

async function removeEntry(id) {
  try {
    const response = await chrome.runtime.sendMessage({ action: "removeSavedTerm", id });
    if (response && response.removed) {
      savedEntries = savedEntries.filter((e) => e.id !== id);
      renderEntries();
    }
  } catch (error) {
    console.error("[WordWise Dictionary] Failed to remove entry:", error);
  }
}

// ============================================
// Export (.doc and .txt)
// ============================================
function exportDictionary(format) {
  if (savedEntries.length === 0) {
    alert("No saved terms to export yet.");
    return;
  }

  const content = format === 'doc' ? buildDocHtml() : buildTxt();
  const mimeType = format === 'doc' ? 'application/msword' : 'text/plain';
  const filename = `wordwise-dictionary.${format}`;

  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);

  console.log(`[WordWise Dictionary] Exported ${savedEntries.length} entries as ${filename}`);
}

// HTML-based .doc — opens natively in Word, Pages and Google Docs
function buildDocHtml() {
  const body = savedEntries.map((entry) => `
    <h2>${escapeHtml(entry.term)}</h2>
    <p>${escapeHtml(entry.explanation).replace(/\n/g, '<br>')}</p>
    ${entry.context ? `<p><em>From: ${escapeHtml(entry.context)}</em></p>` : ''}
    <hr>
  `).join('\n');

  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>WordWise Dictionary</title></head>
<body><h1>WordWise Dictionary</h1><p>Exported ${savedEntries.length} terms on ${new Date().toLocaleDateString()}</p><hr>${body}</body>
</html>`;
}

function buildTxt() {
  return savedEntries.map((entry) => {
    const lines = [
      entry.term.toUpperCase(),
      entry.explanation
    ];
    if (entry.context) lines.push(`From: "${entry.context}"`);
    lines.push(new Date(entry.timestamp).toLocaleString());
    return lines.join('\n');
  }).join('\n\n' + '-'.repeat(50) + '\n\n');
}

// ============================================
// Helpers
// ============================================
function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function formatDate(timestamp) {
  if (!timestamp) return '';
  return new Date(timestamp).toLocaleDateString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric'
  });
}

// ============================================
// Theme (follows the tooltip theme setting)
// ============================================
async function loadTheme() {
  try {
    const result = await chrome.storage.local.get(['tooltipTheme']);
    if (result.tooltipTheme === 'dark') {
      document.body.classList.add('dark');
    }
  } catch (error) {
    console.error("[WordWise Dictionary] Failed to load theme:", error);
  }
}
