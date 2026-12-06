// ============================================
// WordWise Saved Terms Service
// Storage for the user's saved ("favourite") explanations
// ============================================

const SAVED_TERMS_KEY = "savedTerms";

// ============================================
// Small deterministic hash (djb2) — shared util
// Used for saved-entry IDs and cache keys
// ============================================
function hashString(str) {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash + str.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

// Entry ID: same term in a different sentence is a different entry
function getEntryId(term, context) {
  const normalizedTerm = (term || "").toLowerCase();
  if (!context) {
    return normalizedTerm;
  }
  return normalizedTerm + "|" + hashString(context);
}

// ============================================
// Read all saved terms
// ============================================
async function getSavedTerms() {
  const result = await chrome.storage.local.get(SAVED_TERMS_KEY);
  return result[SAVED_TERMS_KEY] || [];
}

// ============================================
// Write all saved terms
// ============================================
async function setSavedTerms(entries) {
  await chrome.storage.local.set({ [SAVED_TERMS_KEY]: entries });
}

// ============================================
// Check if a term (+ context) is currently saved
// ============================================
async function isTermSaved(term, context) {
  const entries = await getSavedTerms();
  const id = getEntryId(term, context);
  return entries.some((entry) => entry.id === id);
}

// ============================================
// Toggle save state for a term
// Returns { saved: boolean, totalCount: number }
// ============================================
async function toggleSaveTerm(entry) {
  const { term, explanation, context, url, title, timestamp } = entry;
  const entries = await getSavedTerms();
  const id = getEntryId(term, context);
  const existingIndex = entries.findIndex((e) => e.id === id);

  let saved;
  if (existingIndex >= 0) {
    entries.splice(existingIndex, 1);
    saved = false;
  } else {
    entries.unshift({
      id: id,
      term: term,
      explanation: explanation,
      context: context || "",
      url: url || "",
      title: title || "",
      timestamp: timestamp || Date.now()
    });
    saved = true;
  }

  await setSavedTerms(entries);
  console.log(`[WordWise Saved] ${saved ? "Saved" : "Removed"}: "${term}" (total: ${entries.length})`);
  return { saved, totalCount: entries.length };
}

// ============================================
// Remove a single saved term by ID
// ============================================
async function removeSavedTerm(id) {
  const entries = await getSavedTerms();
  const filtered = entries.filter((e) => e.id !== id);
  await setSavedTerms(filtered);
  return { removed: entries.length !== filtered.length, totalCount: filtered.length };
}

export {
  SAVED_TERMS_KEY,
  hashString,
  getSavedTerms,
  toggleSaveTerm,
  removeSavedTerm,
  isTermSaved
};
