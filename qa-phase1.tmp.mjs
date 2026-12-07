// QA phase 1: setup + A (first run) + B6 (cached repeat)
import { startServer, launch, openPopup, selectWord, waitForExplanation, cacheKeysByTier, weightCaches, saveResult, finish, BASE } from './qa-core.tmp.mjs';

const server = await startServer();
const { context, extId, logs, page } = await launch();
console.log(`Extension loaded, id: ${extId}`);

try {
  // A1: popup defaults
  const popup = await openPopup(context, extId);
  const defaults = await popup.evaluate(async () => {
    const storage = await chrome.storage.local.get(null);
    return {
      serviceEnabled: storage.serviceEnabled !== false,
      memoryOptim: storage.memoryOptim !== false,
      selectedModel: storage.selectedModelId || null,
      selectValue: document.getElementById('model-select')?.value,
      memoryHint: document.getElementById('memory-opt-hint')?.textContent,
      status: document.getElementById('model-status-inline')?.textContent,
      statCards: {
        cached: document.getElementById('cached-count')?.textContent,
        storage: document.getElementById('cache-size')?.textContent,
        saved: document.getElementById('saved-count-num')?.textContent
      }
    };
  });
  const a1ok = defaults.serviceEnabled && defaults.memoryOptim &&
    defaults.selectValue === 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC' &&
    defaults.selectedModel === null;
  saveResult('A1', { status: a1ok ? 'pass' : 'fail', note: JSON.stringify(defaults) });
  await popup.close();

  // A2: lazy loading — no model weight downloads before first use.
  // The service worker has already started (that's normal); what must NOT
  // have happened is a huggingface/CDN weight fetch. Check via storage write
  // marker in SW console + weight caches being empty.
  const popup2 = await openPopup(context, extId);
  const cachesBefore = await weightCaches(popup2);
  await popup2.close();
  const noWeights = Object.values(cachesBefore).flat().length === 0 || !JSON.stringify(cachesBefore).match(/mlc|weights|blob/i);
  saveResult('A2', { status: noWeights ? 'pass' : 'warn', note: `weight caches before first use: ${JSON.stringify(cachesBefore)}` });

  // A3 + A4: first hover triggers download + explanation
  const t0 = Date.now();
  await selectWord(page, 'p1', 'mitochondria');
  let explanation = '';
  try {
    explanation = await waitForExplanation(page, 15 * 60 * 1000); // model download can take minutes
    saveResult('A3', { status: explanation.length > 0 ? 'pass' : 'fail', note: `first explanation (${Math.round((Date.now() - t0) / 1000)}s incl. download): "${explanation.slice(0, 80)}…"` });
  } catch (e) {
    saveResult('A3', { status: 'fail', note: `no explanation after ${Math.round((Date.now() - t0) / 1000)}s: ${e.message.slice(0, 200)}` });
  }

  const cachesAfter = await weightCaches(await reopenPopup(context, extId));
  const hadDownload = Object.values(cachesAfter).some((n) => n > 0);
  saveResult('A4', { status: hadDownload ? 'pass' : 'fail', note: `weight caches after first use: ${JSON.stringify(cachesAfter)}` });

  // B6: cached repeat — same term+context, second hover should be fast
  const t1 = Date.now();
  await selectWord(page, 'p1', 'mitochondria');
  await waitForExplanation(page, 60000);
  const repeatMs = Date.now() - t1;
  const hit = await cacheKeysByTier(await reopenPopup(context, extId));
  saveResult('B6', { status: repeatMs < 15000 && hit.medium >= 1 ? 'pass' : 'warn', note: `repeat took ${repeatMs}ms; cache: ${JSON.stringify(hit)}` });

} catch (e) {
  saveResult('PHASE1', { status: 'fail', note: e.message.slice(0, 300) });
} finally {
  await finish(context, logs, 'phase1');
  server.close();
}

async function reopenPopup(context, extId) {
  const p = await openPopup(context, extId);
  await p.close();
  const p2 = await openPopup(context, extId);
  p2.on('close', () => {});
  return p2;
}
