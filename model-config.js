// ============================================
// WordWise Model Configuration
// Registry of selectable WebLLM models and
// default selection
// ============================================

// Storage key for the user's explicit model choice
export const MODEL_STORAGE_KEY = "selectedModelId";

// Preferred default for devices with more than 8 GiB of physical RAM.
export const DEFAULT_MODEL_ID = "Qwen2.5-1.5B-Instruct-q4f16_1-MLC";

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

// Read physical capacity, not currently free memory: transient pressure must
// not cause model changes, surprise downloads, or inconsistent cache keys.
// navigator.deviceMemory is rounded/clamped and cannot reliably distinguish
// an 8 GiB machine from a higher-memory machine on all Chrome versions.
export async function readPhysicalMemoryGb(memoryApi = globalThis.chrome?.system?.memory) {
  try {
    const info = await memoryApi?.getInfo();
    const capacity = info?.capacity;
    return Number.isFinite(capacity) && capacity > 0 ? capacity / (1024 ** 3) : null;
  } catch {
    return null;
  }
}

let detectedMemoryPromise;

export async function detectDefaultModelId(env) {
  // Cache hardware detection for this worker lifetime. The same policy is used
  // by initialization, cached-model preloading, cache keys, and the popup.
  const memoryGb = env === undefined
    ? await (detectedMemoryPromise ??= readPhysicalMemoryGb())
    : env.memoryGb;
  return Number.isFinite(memoryGb) && memoryGb > 8
    ? DEFAULT_MODEL_ID
    : getModelByTier('small').id;
}

// Resolve the model to use: an explicit (and valid) user choice
// wins, otherwise use the hardware-based default.
export async function resolveModelId(storedId, env) {
  if (storedId && getModelById(storedId)) {
    return storedId;
  }
  return detectDefaultModelId(env);
}
