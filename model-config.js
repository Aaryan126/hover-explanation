// ============================================
// WordWise Model Configuration
// Registry of selectable WebLLM models and
// default selection
// ============================================

// Storage key for the user's explicit model choice
export const MODEL_STORAGE_KEY = "selectedModelId";

// Default when no valid explicit user choice exists.
export const DEFAULT_MODEL_ID = "Qwen2.5-0.5B-Instruct-q4f16_1-MLC";

// Selectable models, ordered smallest -> largest.
// sizeMb approximates the on-disk download / weight size.
export const MODELS = [
  {
    id: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
    name: "Qwen2.5 0.5B",
    tier: "small",
    label: "Fast",
    params: "0.5B",
    sizeMb: 500,
    description: "Fastest, lowest memory use"
  },
  {
    id: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC",
    name: "Qwen2.5 1.5B",
    tier: "medium",
    label: "Balanced",
    params: "1.5B",
    sizeMb: 1000,
    description: "Good quality, moderate memory use"
  },
  {
    id: "Llama-3.2-3B-Instruct-q4f16_1-MLC",
    name: "Llama 3.2 3B",
    tier: "large",
    label: "Quality",
    params: "3B",
    sizeMb: 1800,
    description: "Best quality, highest memory use"
  }
];

export function getModelById(id) {
  return MODELS.find((model) => model.id === id) || null;
}

export function getModelByTier(tier) {
  return MODELS.find((model) => model.tier === tier) || null;
}

// Keep the async interface used by the background and popup. The default
// is always 0.5B; users can explicitly choose a larger model.
export async function detectDefaultModelId() {
  return DEFAULT_MODEL_ID;
}

// Resolve the model to use: an explicit (and valid) user choice
// wins, otherwise use the 0.5B default.
export async function resolveModelId(storedId, env) {
  if (storedId && getModelById(storedId)) {
    return storedId;
  }
  return detectDefaultModelId(env);
}
