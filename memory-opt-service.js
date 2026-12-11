// ============================================
// WordWise Memory Opt Service
// Keep-alive pings that prevent Chrome from killing
// the service worker during the five-minute retention window,
// or continuously when Memory Opt is OFF.
// ============================================

// A bare setInterval does NOT reset Chrome's ~30s service-worker idle
// timer — but extension API calls do. Writing to storage every 20s is
// the ping: it keeps the worker (and with it, the loaded model) alive.
const KEEPALIVE_INTERVAL_MS = 20000;

let keepAliveInterval = null;

// onPing: optional callback run on every ping (e.g. to recover a
// lost engine). Failures in the callback must not stop the ping.
export function startKeepAlive(onPing) {
  stopKeepAlive();

  console.log("[MemoryOpt] Keep-alive started (worker + model stay resident)");

  keepAliveInterval = setInterval(() => {
    try {
      chrome.storage.local.set({ lastKeepAlive: Date.now() });
      if (onPing) {
        onPing();
      }
    } catch (error) {
      console.warn("[MemoryOpt] Keep-alive ping failed:", error.message);
    }
  }, KEEPALIVE_INTERVAL_MS);
}

export function stopKeepAlive() {
  if (keepAliveInterval) {
    clearInterval(keepAliveInterval);
    keepAliveInterval = null;
    console.log("[MemoryOpt] Keep-alive stopped (worker will idle out after ~30s)");
  }
}

export function isKeepAliveActive() {
  return keepAliveInterval !== null;
}
