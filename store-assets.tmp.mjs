// Store asset generator: screenshots (1280x800) + promo tile (440x280).
// Reuses the QA profile (Fast model already cached → no downloads).
import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import sharp from 'sharp';
import path from 'path';

const ROOT = '/Users/aaryan/Desktop/hover-explanation';
const PROFILE = '/private/var/folders/kq/24ntx4h97hlc01sy6x4t1t_r0000gn/T/opencode/qa-profile';
const OUT = path.join(ROOT, 'store-assets');
const DIST = path.join(ROOT, 'dist');
const PORT = 8901;

// A clean article-style page for the "in action" screenshot
const ARTICLE = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Understanding Cells</title>
<style>
  body { font-family: Georgia, serif; max-width: 720px; margin: 60px auto; color: #1a1a1a; line-height: 1.7; background: #faf9f6; }
  h1 { font-size: 34px; margin-bottom: 8px; }
  .meta { color: #888; font-size: 14px; margin-bottom: 32px; }
  p { font-size: 17px; margin-bottom: 18px; }
  mark { background: #fff3bf; padding: 0 3px; }
</style></head><body>
<h1>The Engine of Life</h1>
<p class="meta">Science Essentials · 4 min read</p>
<p>Every living cell runs on tiny structures most of us never think about.
The <mark>mitochondria</mark> are often called the powerhouses of the cell,
and for good reason: they convert the food you eat into energy your body can use.</p>
<p>This process, called cellular respiration, happens billions of times a second
across the trillions of cells in your body — quietly, efficiently, and without
any conscious effort on your part.</p>
</body></html>`;

const server = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(ARTICLE);
});
await new Promise((r) => server.listen(PORT, r));

fs_mkdir();
const { context, extId } = await launchExt();

// ------------------------------------------------------------
// Shot 1: tooltip in action on the article (1280x800)
// ------------------------------------------------------------
const page = context.pages()[0] || (await context.newPage());
await page.setViewportSize({ width: 1280, height: 800 });
await page.goto(`http://localhost:${PORT}/`);
await selectMitochondria(page);
await page.waitForFunction(() => {
  const t = document.getElementById('wordwise-tooltip');
  const text = document.getElementById('wordwise-tooltip-content')?.textContent || '';
  return t && !t.classList.contains('wordwise-streaming') && text.trim().length > 40;
}, undefined, { timeout: 120000 });
// A selectionchange-triggered second request may replace the answer with
// "Loading..." — wait until the content is stable and real
for (let i = 0; i < 6; i++) {
  await page.waitForTimeout(1500);
  const text = await page.evaluate(() =>
    document.getElementById('wordwise-tooltip-content')?.textContent.trim() || '');
  if (text.length > 40 && !text.includes('Loading')) break;
  await page.waitForFunction(() => {
    const t = document.getElementById('wordwise-tooltip');
    const text = document.getElementById('wordwise-tooltip-content')?.textContent || '';
    return t && !t.classList.contains('wordwise-streaming') && text.trim().length > 40;
  }, undefined, { timeout: 120000 });
}
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/screenshot-1-tooltip.png` });
console.log('✓ screenshot-1-tooltip.png');

// ------------------------------------------------------------
// Shot 3: dictionary page (1280x800) — with realistic entries
// ------------------------------------------------------------
const seedPopup = await context.newPage();
await seedPopup.goto(`chrome-extension://${extId}/popup/popup.html`);
await seedPopup.waitForTimeout(500);
await seedPopup.evaluate(async () => {
  const now = Date.now();
  await chrome.storage.local.set({
    savedTerms: [
      {
        id: 'mitochondria',
        term: 'mitochondria',
        explanation: 'Mitochondria are small, membrane-bound organelles that generate most of the chemical energy a cell needs to function.',
        context: 'The mitochondria are often called the powerhouses of the cell.',
        url: 'https://example.com/science/cells',
        title: 'Understanding Cells',
        timestamp: now - 3600e3
      },
      {
        id: 'photosynthesis|1a2b3c',
        term: 'photosynthesis',
        explanation: 'Photosynthesis is the process by which plants convert sunlight, water, and carbon dioxide into oxygen and energy-rich glucose.',
        context: 'Photosynthesis converts sunlight into chemical energy inside plants.',
        url: 'https://example.com/biology/plants',
        title: 'How Plants Feed Themselves',
        timestamp: now - 7200e3
      },
      {
        id: 'entanglement',
        term: 'entanglement',
        explanation: 'Quantum entanglement is a phenomenon where two particles become linked so that the state of one instantly relates to the state of the other.',
        context: 'Quantum entanglement links particles instantly across any distance.',
        url: 'https://example.com/physics/quantum',
        title: 'Spooky Action at a Distance',
        timestamp: now - 10800e3
      }
    ]
  });
});
await seedPopup.close();

const dict = await context.newPage();
await dict.setViewportSize({ width: 1280, height: 800 });
await dict.goto(`chrome-extension://${extId}/dictionary/dictionary.html`);
await dict.waitForTimeout(700);
await dict.screenshot({ path: `${OUT}/screenshot-3-dictionary.png` });
console.log('✓ screenshot-3-dictionary.png');
await dict.close();

// ------------------------------------------------------------
// Shot 2b: popup UI (element shot → composed onto 1280x800 canvas)
// If store-assets/popup-raw-manual.png exists, it is used instead of a
// live capture (user-provided screenshot takes precedence).
// ------------------------------------------------------------
const MANUAL_POPUP = path.join(OUT, 'popup-raw-manual.png');
let popupSource;
if (fs.existsSync(MANUAL_POPUP)) {
  popupSource = MANUAL_POPUP;
  console.log('using manual popup capture');
} else {
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 400, height: 900 });
  await popup.goto(`chrome-extension://${extId}/popup/popup.html`);
  await popup.waitForFunction(() => document.getElementById('model-select')?.options.length >= 3, undefined, { timeout: 10000 });
  // Restore default state for the screenshot (QA runs left toggles non-default)
  await popup.evaluate(async () => {
    await chrome.storage.local.set({ memoryOptim: true, contextEnabled: true, tooltipTheme: 'light' });
  });
  await popup.reload();
  await popup.waitForFunction(() => document.getElementById('model-select')?.options.length >= 3, undefined, { timeout: 10000 });
  await popup.waitForTimeout(600);
  await popup.locator('.container').screenshot({ path: `${OUT}/popup-raw.png` });
  await popup.close();
  popupSource = `${OUT}/popup-raw.png`;
}

const popupMeta = await sharp(popupSource).metadata();
// The manual capture includes a sliver of the page behind the popup on its
// left edge and ends mid-row — crop both away to clean boundaries
const cropLeft = popupSource === MANUAL_POPUP ? 12 : 0;
const cropHeight = popupSource === MANUAL_POPUP
  ? Math.min(popupMeta.height, 1085)
  : popupMeta.height;
const cropWidth = popupMeta.width - cropLeft;
// Frame the popup shot with a border, then place it on the right side of
// the 1280x800 SVG canvas
const frame = 24;
const framedH = Math.min(cropHeight + frame * 2, 760);
const popupFramed = await sharp(popupSource)
  .extract({ left: cropLeft, top: 0, width: cropWidth, height: cropHeight })
  .resize({ height: framedH - frame * 2 })
  .extend({ top: frame, bottom: frame, left: frame, right: frame, background: '#e8e8e8' })
  .png().toBuffer();
const framedMeta = await sharp(popupFramed).metadata();
const popupLeft = 1280 - framedMeta.width - 80;
const popupTop = Math.floor((800 - framedMeta.height) / 2);

const shot2Svg = Buffer.from(`
<svg width="1280" height="800" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="1" stop-color="#f0f0f0"/>
    </linearGradient>
  </defs>
  <rect width="1280" height="800" fill="url(#bg)"/>
  <text x="110" y="300" font-family="Helvetica, Arial, sans-serif" font-size="52" font-weight="800" fill="#111111">Explain It</text>
  <text x="110" y="352" font-family="Helvetica, Arial, sans-serif" font-size="24" fill="#444444">Instant explanations for any text you select.</text>
  <text x="110" y="392" font-family="Helvetica, Arial, sans-serif" font-size="24" fill="#444444">Free. Private. Runs entirely on your device.</text>
  <text x="110" y="470" font-family="Helvetica, Arial, sans-serif" font-size="17" fill="#777777">✓ Local AI model — nothing leaves your browser</text>
  <text x="110" y="500" font-family="Helvetica, Arial, sans-serif" font-size="17" fill="#777777">✓ Choose your model size  ✓ Save terms to your dictionary</text>
</svg>`);

await sharp(shot2Svg)
  .composite([{
    input: popupFramed,
    left: popupLeft,
    top: popupTop
  }])
  .png()
  .toFile(`${OUT}/screenshot-2-popup.png`);
console.log('✓ screenshot-2-popup.png');

// ------------------------------------------------------------
// Promo tile 440x280 — white background, black tile logo
// ------------------------------------------------------------
const tileSvg = Buffer.from(`
<svg width="440" height="280" xmlns="http://www.w3.org/2000/svg">
  <rect width="440" height="280" fill="#ffffff"/>
  <g transform="translate(36, 80) scale(0.859)">
    <rect x="8" y="8" width="112" height="112" rx="28" fill="#000000"/>
    <rect x="22" y="22" width="84" height="64" rx="14" fill="#FFFFFF"/>
    <path d="M38 82 L34 106 L60 82 Z" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="4" stroke-linejoin="round"/>
    <rect x="34" y="36" width="60" height="16" rx="5" fill="#000000"/>
    <rect x="34" y="62" width="38" height="9" rx="4.5" fill="#9CA3AF"/>
  </g>
  <text x="180" y="122" font-family="Helvetica, Arial, sans-serif" font-size="34" font-weight="800" fill="#111111">Explain It</text>
  <text x="180" y="156" font-family="Helvetica, Arial, sans-serif" font-size="17" fill="#444444">Instant explanations</text>
  <text x="180" y="180" font-family="Helvetica, Arial, sans-serif" font-size="17" fill="#444444">for any text you select.</text>
  <text x="180" y="216" font-family="Helvetica, Arial, sans-serif" font-size="14" fill="#888888">Free · Private · On-device AI</text>
</svg>`);
await sharp(tileSvg).png().toFile(`${OUT}/promo-tile-440x280.png`);
console.log('✓ promo-tile-440x280.png');

await context.close();
server.close();
console.log('Done.');

// ------------------------------------------------------------
async function launchExt() {
  const context = await chromium.launchPersistentContext(PROFILE, {
    headless: false,
    viewport: { width: 1280, height: 800 },
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`]
  });
  let extId = null;
  for (let i = 0; i < 30 && !extId; i++) {
    extId = context.serviceWorkers()
      .map((sw) => sw.url().match(/chrome-extension:\/\/([^/]+)/)?.[1])
      .find(Boolean) || null;
    if (!extId) await new Promise((r) => setTimeout(r, 500));
  }
  if (!extId) throw new Error('extension not found');
  return { context, extId };
}

async function selectMitochondria(page) {
  await page.evaluate(() => {
    const mark = document.querySelector('mark');
    const node = mark.firstChild;
    const range = document.createRange();
    range.setStart(node, 0);
    range.setEnd(node, node.textContent.length);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    mark.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
}

function fs_mkdir() {
  import('fs').then((f) => f.mkdirSync(OUT, { recursive: true }));
}
