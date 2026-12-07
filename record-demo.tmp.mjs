// Record a ~12s demo video: Wikipedia page, two highlighted selections with
// streaming tooltips, page-zoom "camera moves", ending on the popup.
// Output: raw webm (per-page) in OUT/video-raw, converted to MP4 separately.
import { chromium } from 'playwright';
import http from 'http';
import path from 'path';

const ROOT = '/Users/aaryan/Desktop/hover-explanation';
const PROFILE = '/private/var/folders/kq/24ntx4h97hlc01sy6x4t1t_r0000gn/T/opencode/qa-profile';
const VIDEO_DIR = '/private/var/folders/kq/24ntx4h97hlc01sy6x4t1t_r0000gn/T/opencode/video-raw';
const DIST = path.join(ROOT, 'dist');
const PORT = 8902;

const context = await chromium.launchPersistentContext(PROFILE, {
  headless: false,
  viewport: { width: 1280, height: 800 },
  recordVideo: { dir: VIDEO_DIR, size: { width: 1280, height: 800 } },
  args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`]
});

// Wikipedia-style article fixture (serif, centered column)
const ARTICLE = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Photosynthesis</title>
<style>
  body { font-family: 'Times New Roman', serif; background: #ffffff; color: #202122; margin: 0; }
  .column { max-width: 800px; margin: 0 auto; padding: 48px 32px; }
  h1 { font-size: 30px; font-weight: 400; border-bottom: 1px solid #a2a9b1; padding-bottom: 8px; }
  p { font-size: 16.5px; line-height: 1.75; margin-bottom: 16px; }
  .infobox-note { font-size: 13px; color: #54595d; }
</style></head><body><div class="column" id="article">
<h1>Photosynthesis</h1>
<p class="infobox-note">From Life Sciences, the free encyclopedia</p>
<p><b>Photosynthesis</b> is the process used by plants, algae and some bacteria to
convert <b>light energy</b> into <b>chemical energy</b> that is later released to
fuel the organism's activities.</p>
<p>During photosynthesis, chlorophyll inside the chloroplasts absorbs sunlight,
and the plant combines water and carbon dioxide to produce glucose and oxygen.
This reaction is the foundation of nearly every food chain on Earth, feeding
almost all life either directly or indirectly.</p>
<p>The overall efficiency of photosynthesis has fascinated scientists for
centuries, and modern research continues to explore how crops might be
engineered to capture sunlight more effectively.</p>
</div></body></html>`;

let extId = null;
for (let i = 0; i < 30 && !extId; i++) {
  extId = context.serviceWorkers()
    .map((sw) => sw.url().match(/chrome-extension:\/\/([^/]+)/)?.[1])
    .find(Boolean) || null;
  if (!extId) await new Promise((r) => setTimeout(r, 500));
}
if (!extId) throw new Error('extension not found');

const page = context.pages()[0] || (await context.newPage());
// Local http server: content scripts don't run on data: URLs
const server = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(ARTICLE);
});
await new Promise((r) => server.listen(PORT, r));
await page.goto(`http://localhost:${PORT}/`);
await page.waitForSelector('#article p');
await page.waitForTimeout(900);

const prevTexts = [];

async function selectPhrase(phrase) {
  await page.evaluate((target) => {
    const root = document.getElementById('article');
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const idx = node.textContent.indexOf(target);
      if (idx >= 0) {
        const range = document.createRange();
        range.setStart(node, idx);
        range.setEnd(node, idx + target.length);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        node.parentElement.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        return;
      }
    }
  }, phrase);
}

async function waitTooltip(prevTexts) {
  await page.waitForSelector('#wordwise-tooltip.wordwise-tooltip-visible', { timeout: 30000 });
  await page.waitForFunction((prev) => {
    const t = document.getElementById('wordwise-tooltip');
    const text = document.getElementById('wordwise-tooltip-content')?.textContent || '';
    return t && !t.classList.contains('wordwise-streaming') &&
      text.trim().length > 40 && text.trim() !== prev;
  }, prevTexts[prevTexts.length - 1] || '', { timeout: 60000 });
  // settle: a selectionchange-triggered second request may restart the tooltip
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(900);
    const text = await page.evaluate(() =>
      document.getElementById('wordwise-tooltip-content')?.textContent.trim() || '');
    if (text.length > 40 && !text.includes('Loading')) break;
    await page.waitForFunction((prev) => {
      const t = document.getElementById('wordwise-tooltip');
      const text = document.getElementById('wordwise-tooltip-content')?.textContent || '';
      return t && !t.classList.contains('wordwise-streaming') &&
        text.trim().length > 40 && text.trim() !== prev;
    }, prevTexts[prevTexts.length - 1] || '', { timeout: 60000 });
  }
  prevTexts.push(await page.evaluate(() =>
    document.getElementById('wordwise-tooltip-content')?.textContent.trim() || ''));
}

// Zoom centered on the tooltip: scale the page and pan it so the
// tooltip's center lands at the viewport center — the "camera" pushes
// in on the tooltip and it stays fully in frame at any zoom level
const zoom = (level) => page.evaluate((z) => {
  const t = document.getElementById('wordwise-tooltip');
  if (t && z !== 1) {
    const r = t.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    document.body.style.transformOrigin = '0 0';
    document.body.style.transform = `translate(${640 - z * cx}px, ${400 - z * cy}px) scale(${z})`;
  } else {
    document.body.style.transform = 'none';
  }
}, level);

// --- Beat 1: single word ---
await selectPhrase('photosynthesis');
await waitTooltip(prevTexts);
await page.waitForTimeout(700);

// --- Zoom in on the tooltip, hold, zoom back ---
await zoom(1.45);
await page.waitForTimeout(1600);
await zoom(1.0);
await page.waitForTimeout(500);

// --- Dismiss, then Beat 2: multi-word phrase ---
await page.mouse.click(10, 500);
await page.waitForTimeout(700);
await selectPhrase('chemical energy');
await waitTooltip(prevTexts);
await page.waitForTimeout(600);
await zoom(1.45);
await page.waitForTimeout(1600);
await zoom(1.0);
await page.waitForTimeout(600);

// --- Beat 3: the popup (same tab, so the video continues) ---
await page.goto(`chrome-extension://${extId}/popup/popup.html`);
await page.waitForFunction(() => document.getElementById('model-select')?.options.length >= 3, undefined, { timeout: 20000 });
await page.waitForTimeout(2200);

await context.close();
server.close();
console.log('recording done');
