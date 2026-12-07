// ============================================
// WordWise Explanation Styles
// Prompt variants for depth modes (popup setting)
// and follow-up actions (tooltip footer).
// Imported by webllm-service.js (bundled with the background).
// ============================================

// Depth modes — used when a fresh explanation is requested.
// `instruction` is spliced into the user prompt; `maxTokens` bounds the reply.
const DEPTH_STYLES = {
  quick: {
    label: "Quick",
    instruction: "in 1-2 clear sentences",
    maxTokens: 150
  },
  detailed: {
    label: "Detailed",
    instruction: "in one clear, well-structured paragraph of 4-6 sentences. Cover what it is, how it works, and why it matters",
    maxTokens: 300
  },
  eli5: {
    label: "ELI5",
    instruction: "like I'm five: very simple words, short sentences, and one friendly everyday analogy",
    maxTokens: 220
  }
};

// Follow-up actions — self-contained prompts (term + context + instruction),
// so they cache cleanly under their own cache-key variant.
const FOLLOWUP_STYLES = {
  simplify: {
    label: "Simplify",
    instruction: "in the simplest possible words. No jargon at all; very short sentences",
    maxTokens: 150
  },
  example: {
    label: "Example",
    instruction: "in 1-2 sentences, then give one concrete, everyday example that makes it obvious",
    maxTokens: 220
  },
  more: {
    label: "More detail",
    instruction: "in more depth: how it works, why it matters, and one common misconception",
    maxTokens: 300
  }
};

const DEFAULT_DEPTH = "quick";

// ============================================
// Style lookups
// ============================================

function getDepthStyle(depthId) {
  return DEPTH_STYLES[depthId] || DEPTH_STYLES[DEFAULT_DEPTH];
}

function getFollowupStyle(followupId) {
  return FOLLOWUP_STYLES[followupId] || null;
}

export {
  DEPTH_STYLES,
  FOLLOWUP_STYLES,
  DEFAULT_DEPTH,
  getDepthStyle,
  getFollowupStyle
};
