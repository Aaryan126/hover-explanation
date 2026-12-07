// ============================================
// WordWise WebLLM Service
// Handles local LLM inference using WebLLM
// ============================================

import * as webllm from "@mlc-ai/web-llm";

import { DEFAULT_DEPTH, getDepthStyle, getFollowupStyle } from "./explanation-styles.js";

// Configuration
const MODEL_ID = "Qwen2.5-1.5B-Instruct-q4f16_1-MLC"; // Newer + better quality than Phi-2, ~1GB, fast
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

// ============================================
// Initialize WebLLM Engine
// ============================================
async function initializeEngine(progressCallback) {
  if (isReady && engine) {
    console.log("[WebLLM] Engine already initialized");
    return engine;
  }

  if (isInitializing) {
    console.log("[WebLLM] Engine initialization already in progress");
    // Wait for initialization to complete
    while (isInitializing) {
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    return engine;
  }

  try {
    isInitializing = true;
    console.log(`[WebLLM] Initializing engine with model: ${MODEL_ID}`);

    // Create engine with progress callback
    engine = await webllm.CreateMLCEngine(MODEL_ID, {
      initProgressCallback: (progress) => {
        console.log(`[WebLLM] Loading progress: ${progress.text}`);
        if (progressCallback) {
          progressCallback(progress);
        }
      }
    });

    isReady = true;
    isInitializing = false;
    console.log("[WebLLM] Engine initialized successfully");
    return engine;

  } catch (error) {
    isInitializing = false;
    isReady = false;
    console.error("[WebLLM] Failed to initialize engine:", error);
    throw new Error(`WebLLM initialization failed: ${error.message}`);
  }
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
    if (engine) {
      console.log("[WebLLM] Resetting engine");
      // WebLLM doesn't have explicit cleanup, just reset state
      engine = null;
      isReady = false;
      isInitializing = false;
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
  initializeEngine,
  generateExplanation,
  generateExplanationStreaming,
  isEngineReady,
  getInitStatus,
  resetEngine
};
