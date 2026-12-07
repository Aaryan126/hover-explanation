// QA harness core — shared launch/server/helpers for the phase runners.
import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';

export const ROOT = '/Users/aaryan/Desktop/hover-explanation';
export const PROFILE = '/private/var/folders/kq/24ntx4h97hlc01sy6x4t1t_r0000gn/T/opencode/qa-profile';
export const OUT_DIR = '/private/var/folders/kq/24ntx4h97hlc01sy6x4t1t_r0000gn/T/opencode';
export const DIST = path.join(ROOT, 'dist');
export const PORT = 8899;
export const BASE = `http://localhost:${PORT}`;

// ------------------------------------------------------------
// Local test pages (stable, offline-friendly fixtures)
// ------------------------------------------------------------
const wrap = (body) => `<!DOCTYPE html><html><head><title>QA</title></head><body>${body}</body></html>`;

const PAGES = {
  '/': wrap(`
    <h1>QA Test Page</h1>
    <p id="p1">The mitochondria is the powerhouse of the cell and produces energy.</p>
    <p id="p2">I sat by the river bank and watched the water flow past all day.</p>
    <p id="p3">Photosynthesis converts sunlight into chemical energy inside plants.</p>
    <p id="p4">Emoji test: hover near 🧬 and 東京 here.</p>
  `),
  '/spa': wrap(`
    <h1>SPA Test</h1>
    <div id="content"><p id="spa1">Initial content about volcanoes and magma chambers.</p></div>
    <script>
      function navigate() {
        history.pushState({}, '', '/spa2');
        document.getElementById('content').innerHTML =
          '<p id="spa2">After navigation: quantum entanglement links particles instantly.</p>';
      }
    </script>
    <button onclick="navigate()">Go</button>
  `)
};

export function startServer() {
  const server = http.createServer((req, res) => {
    const pathName = req.url.split('?')[0];
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(PAGES[pathName] || PAGES['/']);
  });
  return new Promise((resolve) => server.listen(PORT, () => resolve(server)));
}

// ------------------------------------------------------------
// Launch Chromium with the extension, collect console output
// ------------------------------------------------------------
export async function launch() {
  const context = await chromium.launchPersistentContext(PROFILE, {
    headless: false,
    viewport: { width: 1280, height: 900 },
    args: [
      `--disable-extensions-except=${DIST}`,
      `--load-extension=${DIST}`
    ]
  });

  const logs = [];
  const capture = (source) => (msg) => {
    logs.push(`[${new Date().toISOString()}] [${source}] ${msg.type()}: ${msg.text()}`);
  };

  const attach = (target, name) => {
    target.on('console', capture(name));
    target.on('pageerror', (err) => logs.push(`[${name}] PAGEERROR: ${err.message}`));
  };
  context.on('page', (p) => attach(p, 'page'));
  context.on('serviceworker', (sw) => attach(sw, 'sw'));

  // Extension id from the background service worker URL
  let extId = null;
  for (let i = 0; i < 30 && !extId; i++) {
    extId = context.serviceWorkers()
      .map((sw) => sw.url().match(/chrome-extension:\/\/([^/]+)/)?.[1])
      .find(Boolean) || null;
    if (!extId) await new Promise((r) => setTimeout(r, 500));
  }
  if (!extId) throw new Error('Extension service worker never appeared');

  for (const sw of context.serviceWorkers()) attach(sw, 'sw');
  for (const p of context.pages()) attach(p, 'page');

  const page = context.pages()[0] || (await context.newPage());
  await page.goto(`${BASE}/`);
  attach(page, 'page');

  return { context, extId, logs, page };
}

// ------------------------------------------------------------
// Helpers
// ------------------------------------------------------------

// Programmatic word selection + mouseup → triggers the content script
export async function selectWord(page, paragraphId, word) {
  const found = await page.evaluate(([pid, targetWord]) => {
    const p = document.getElementById(pid);
    if (!p) return 'no-paragraph:' + pid;
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const idx = node.textContent.indexOf(targetWord);
      if (idx >= 0) {
        const range = document.createRange();
        range.setStart(node, idx);
        range.setEnd(node, idx + targetWord.length);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        // Dispatch on a real element (as a browser would) — document
        // has no .closest, which would crash the content script handler
        p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        return 'ok';
      }
    }
    return 'word-not-found:' + targetWord;
  }, [paragraphId, word]);
  if (found !== 'ok') {
    throw new Error(`selectWord failed: ${found}`);
  }
}

// Wait for the explanation to finish streaming in the tooltip.
// prevText: the previous tooltip content — the new text must differ,
// otherwise an already-visible tooltip passes instantly.
export async function waitForExplanation(page, timeoutMs = 60000, prevText = '') {
  await page.waitForSelector('#wordwise-tooltip.wordwise-tooltip-visible', { timeout: 15000 });
  await page.waitForFunction(([prev]) => {
    const t = document.getElementById('wordwise-tooltip');
    const text = document.getElementById('wordwise-tooltip-content')?.textContent || '';
    return t && !t.classList.contains('wordwise-streaming') &&
      text.trim().length > 0 && text.trim() !== prev;
  }, [prevText], { timeout: timeoutMs });
  return page.evaluate(() =>
    document.getElementById('wordwise-tooltip-content')?.textContent.trim() || ''
  );
}

// Close the tooltip by clicking an empty part of the page, then wait
// until it is hidden (mirrors a real user clicking elsewhere)
export async function dismissTooltip(page) {
  const visible = await tooltipVisible(page);
  if (!visible) return;
  await page.mouse.click(10, 500);
  await page.waitForFunction(() => {
    const t = document.getElementById('wordwise-tooltip');
    return !t || t.classList.contains('wordwise-tooltip-hidden');
  }, { timeout: 5000 }).catch(() => {});
}

export async function tooltipVisible(page) {
  return page.evaluate(() =>
    Boolean(document.querySelector('#wordwise-tooltip.wordwise-tooltip-visible'))
  );
}

export function popupUrl(extId) {
  return `chrome-extension://${extId}/popup/popup.html`;
}

export async function openPopup(context, extId) {
  const popup = await context.newPage();
  await popup.goto(popupUrl(extId));
  await popup.waitForSelector('#model-select');
  // Wait for popup.js to finish wiring listeners (state loads asynchronously)
  await popup.waitForTimeout(700);
  return popup;
}

// Count explanation cache entries per model tier (via extension storage)
export async function cacheKeysByTier(popup) {
  return popup.evaluate(async () => {
    const all = await chrome.storage.local.get(null);
    const counts = { small: 0, medium: 0, large: 0, other: 0 };
    for (const key of Object.keys(all)) {
      if (!key.startsWith('explanation:')) continue;
      const tier = key.split(':').pop();
      counts[tier in counts ? tier : 'other']++;
    }
    return counts;
  });
}

// WebGPU weight caches of the extension origin (popup origin == extension origin)
export async function weightCaches(popup) {
  return popup.evaluate(async () => {
    const names = await caches.keys();
    const out = {};
    for (const name of names) {
      const cache = await caches.open(name);
      out[name] = (await cache.keys()).length;
    }
    return out;
  });
}

// ------------------------------------------------------------
// Results (persisted across phases)
// ------------------------------------------------------------
const RESULTS_FILE = path.join(OUT_DIR, 'qa-results.json');

function loadResults() {
  try {
    return JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf8'));
  } catch {
    return {};
  }
}

export function saveResult(id, data) {
  const results = loadResults();
  results[id] = { ...data, at: new Date().toISOString() };
  fs.writeFileSync(RESULTS_FILE, JSON.stringify(results, null, 2));
  const mark = data.status === 'pass' ? '✅' : data.status === 'fail' ? '❌' : '⚠️';
  console.log(`${mark} ${id}: ${data.status}${data.note ? ' — ' + data.note : ''}`);
}

export function dumpLogs(logs, phase) {
  const file = path.join(OUT_DIR, `qa-console-${phase}.log`);
  fs.writeFileSync(file, logs.join('\n'));
  return file;
}

export async function finish(context, logs, phase) {
  dumpLogs(logs, phase);
  await context.close();
}
