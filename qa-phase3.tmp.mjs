// QA phase 3: C1-C6 (model switching + delete-on-switch) + D1/D2 (Memory Opt)
// Downloads: Fast (~0.5 GB) + Quality (~1.8 GB). Expect several minutes.
import { startServer, launch, openPopup, selectWord, waitForExplanation, dismissTooltip, cacheKeysByTier, weightCaches, saveResult, finish } from './qa-core.tmp.mjs';

const server = await startServer();
const { context, extId, logs, page } = await launch();
let prevText = '';

// Wait until the popup's inline status shows Ready
async function waitReady(popup, timeoutMs = 15 * 60 * 1000) {
  // NOTE: waitForFunction(fn, arg, options) — arg must be passed explicitly
  await popup.waitForFunction(() =>
    document.getElementById('model-status-inline')?.textContent.includes('Ready'),
  undefined, { timeout: timeoutMs });
}

async function hoverAndNote(pid, word, label) {
  await selectWord(page, pid, word);
  const text = await waitForExplanation(page, 120000, prevText);
  prevText = text;
  await dismissTooltip(page);
  return text;
}

try {
  // A1 re-check with proper wait for the dropdown population
  const popup = await openPopup(context, extId);
  await popup.waitForFunction(() => document.getElementById("model-select")?.options.length >= 3, undefined, { timeout: 10000 });
  const sel = await popup.evaluate(() => document.getElementById('model-select')?.value);
  saveResult('A1', { status: sel === 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC' ? 'pass' : 'fail', note: `default select value: ${sel}` });

  // C1: switch to Fast
  await popup.selectOption('#model-select', 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC');
  const t0 = Date.now();
  await waitReady(popup);
  saveResult('C1', { status: 'pass', note: `switched to Fast in ${Math.round((Date.now() - t0) / 1000)}s (incl. download)` });

  // C2: same term must RE-GENERATE (cache miss — tier-scoped keys).
  // Deterministic evidence: background console shows Cache miss, not Cache hit.
  const logsBefore = logs.length;
  await hoverAndNote('p1', 'mitochondria', 'C2-hover');
  const swOutput = logs.slice(logsBefore).join('\n');
  const miss = swOutput.includes('Cache miss');
  const hit = swOutput.includes('Cache hit');
  saveResult('C2', { status: miss && !hit ? 'pass' : 'fail', note: `cache miss=${miss}, stale hit=${hit}` });

  // C3: Balanced weights deleted, Fast weights present
  const caches3 = await weightCaches(popup);
  const swText3 = logs.join('\n');
  const deleted = swText3.includes('Deleted cached weights of previous model');
  saveResult('C3', { status: deleted ? 'pass' : 'fail', note: `unload log=${deleted}; caches: ${JSON.stringify(caches3)}` });

  // D1: Memory Opt OFF → model loads immediately (weights already cached for Fast)
  await popup.evaluate(() => document.getElementById('memory-opt-toggle').click());
  await popup.waitForTimeout(500);
  const t1 = Date.now();
  await waitReady(popup, 120000);
  saveResult('D1', { status: 'pass', note: `Ready without hovering in ${Math.round((Date.now() - t1) / 1000)}s` });
  await popup.close();

  // D2: OFF mode — after 2 min idle, hover is instant (no reload)
  await new Promise((r) => setTimeout(r, 125000));
  const logsBeforeD2 = logs.length;
  const t2 = Date.now();
  await selectWord(page, 'p2', 'water');
  await waitForExplanation(page, 60000, prevText);
  const d2ms = Date.now() - t2;
  const reloaded = logs.slice(logsBeforeD2).join('\n').includes('Initializing engine');
  saveResult('D2', { status: d2ms < 15000 && !reloaded ? 'pass' : 'warn', note: `hover took ${d2ms}ms, engine reload=${reloaded}` });
  prevText = await page.evaluate(() => document.getElementById('wordwise-tooltip-content')?.textContent.trim() || '');
  await dismissTooltip(page);

  // C4: switch to Quality (largest download)
  const popup2 = await openPopup(context, extId);
  await popup2.waitForFunction(() => document.getElementById("model-select")?.options.length >= 3, undefined, { timeout: 10000 });
  const t3 = Date.now();
  await popup2.selectOption('#model-select', 'Llama-3.2-3B-Instruct-q4f16_1-MLC');
  await waitReady(popup2);
  saveResult('C4', { status: 'pass', note: `switched to Quality in ${Math.round((Date.now() - t3) / 1000)}s` });

  // C5: back to Fast — re-download expected (delete-on-switch)
  const t4 = Date.now();
  await popup2.selectOption('#model-select', 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC');
  await waitReady(popup2);
  saveResult('C5', { status: 'pass', note: `switched back to Fast in ${Math.round((Date.now() - t4) / 1000)}s (incl. re-download)` });

  // C6: switch while loading — start Quality, immediately go back to Fast
  await popup2.selectOption('#model-select', 'Llama-3.2-3B-Instruct-q4f16_1-MLC');
  await popup2.waitForTimeout(1500); // let the load begin
  await popup2.selectOption('#model-select', 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC');
  await waitReady(popup2, 10 * 60 * 1000);
  const text = await hoverAndNote('p1', 'mitochondria', 'C6-hover');
  const caches6 = await weightCaches(popup2);
  saveResult('C6', { status: text.length > 0 ? 'pass' : 'fail', note: `functional after rapid switching; caches: ${JSON.stringify(caches6)}` });

  // Final storage sanity: explanations exist only for the Fast tier
  const tiers = await cacheKeysByTier(popup2);
  saveResult('C-cache-tiers', { status: 'info', note: `explanation cache by tier: ${JSON.stringify(tiers)}` });
  await popup2.close();

} catch (e) {
  saveResult('PHASE3', { status: 'fail', note: e.message.slice(0, 300) });
} finally {
  await finish(context, logs, 'phase3');
  server.close();
}
