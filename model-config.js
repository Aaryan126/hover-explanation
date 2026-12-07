// ============================================
// WordWise Model Configuration
// Registry of selectable WebLLM models and
// capability-based default selection
// ============================================

// Storage key for the user's explicit model choice
export const MODEL_STORAGE_KEY = "selectedModelId";

// Fallback default when no user choice exists (the "Balanced" tier)
const BALANCED_MODEL_ID = "Qwen2.5-1.5B-Instruct-q4f16_1-MLC";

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

// ============================================
// Capability Detection
// Decides the default model based on what the
// device can comfortably run. Only ever lowers
// the default — never blocks a user's choice.
// The env parameter makes the decision logic
// testable without a real browser environment.
// ============================================
export async function detectDefaultModelId(env) {
  const e = env || await buildDeviceEnv();

  // navigator.deviceMemory is an approximate RAM size in GB,
  // capped at 8 — so values below 8 mean "less than 8 GB".
  // Memory-constrained or low-core devices get the small model.
  const lowMemory =
    typeof e.deviceMemory === "number" && e.deviceMemory < 8;
  const lowCores =
    typeof e.cores === "number" && e.cores <= 4;

  if (lowMemory || lowCores) {
    return getModelByTier("small").id;
  }

  // No WebGPU at all, or only a software (CPU) adapter —
  // too slow for anything but the smallest model.
  if (e.hasGpu === false || e.isFallbackAdapter === true) {
    return getModelByTier("small").id;
  }

  return BALANCED_MODEL_ID;
}

// Gather real device capabilities. `hasGpu` is undefined when the
// WebGPU probe fails, which means "unknown" — don't downgrade.
async function buildDeviceEnv() {
  const hasNavigator = typeof navigator !== "undefined";
  const hasGpu = hasNavigator && typeof navigator.gpu !== "undefined";

  let isFallbackAdapter = false;
  if (hasGpu) {
    try {
      const adapter = await navigator.gpu.requestAdapter();
      isFallbackAdapter = Boolean(adapter && adapter.isFallbackAdapter);
    } catch (error) {
      console.warn("[ModelConfig] GPU adapter check failed:", error.message);
      isFallbackAdapter = false;
    }
  }

  return {
    deviceMemory: hasNavigator && typeof navigator.deviceMemory === "number"
      ? navigator.deviceMemory
      : null,
    cores: hasNavigator && typeof navigator.hardwareConcurrency === "number"
      ? navigator.hardwareConcurrency
      : null,
    hasGpu,
    isFallbackAdapter
  };
}

// Resolve the model to use: an explicit (and valid) user choice
// wins, otherwise detect from device capabilities.
export async function resolveModelId(storedId, env) {
  if (storedId && getModelById(storedId)) {
    return storedId;
  }
  return detectDefaultModelId(env);
}
