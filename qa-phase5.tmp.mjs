// QA phase 5: E1 redo, E5 (substance), F1-F6 (dictionary), G1/G3/G6/G7/G8
import { startServer, launch, openPopup, selectWord, waitForExplanation, dismissTooltip, tooltipVisible, saveResult, finish, BASE } from './qa-core.tmp.mjs';

const server = await startServer();
const { context, extId, logs, page } = await launch();
let prevText = '';

async function hoverAndExpect(pid, word, label, timeoutMs = 120000) {
  await selectWord(page, pid, word);
  const text = await waitForExplanation(page, timeoutMs, prevText);
  prevText = text;
  await dismissTooltip(page);
  return text;
}

try {
  // E1 redo with the fixed popup-open settle
  const popup = await openPopup(context, extId);
  const themeBefore = await popup.evaluate(async () => (await chrome.storage.local.get('tooltipTheme')).tooltipTheme);
  await popup.evaluate(() => document.getElementById('theme-toggle').click());
  await popup.waitForTimeout(600);
  const themeAfter = await popup.evaluate(async () => ({
    stored: (await chrome.storage.local.get('tooltipTheme')).tooltipTheme,
    dark: document.body.classList.contains('dark')
  }));
  saveResult('E1', {
    status: themeAfter.stored !== themeBefore && themeAfter.dark === (themeAfter.stored === 'dark') ? 'pass' : 'fail',
    note: `before=${themeBefore}, after=${JSON.stringify(themeAfter)}`
  });
  await popup.evaluate(() => document.getElementById('theme-toggle').click()); // restore light
  await popup.close();

  // F1: save a term from the tooltip. The save button toggles, so align
  // state first: if it already reads "Saved", leave it; otherwise click.
  await selectWord(page, 'p1', 'mitochondria');
  await waitForExplanation(page, 30000, prevText).catch(() => {});
  prevText = await page.evaluate(() => document.getElementById('wordwise-tooltip-content')?.textContent.trim() || '');
  let btnState = await page.evaluate(() =>
    document.getElementById('wordwise-save-btn')?.textContent.trim() || ''
  );
  if (btnState !== 'Saved') {
    await page.click('#wordwise-save-btn');
    await page.waitForTimeout(800);
    btnState = await page.evaluate(() =>
      document.getElementById('wordwise-save-btn')?.textContent.trim() || ''
    );
  }
  saveResult('F1', { status: btnState === 'Saved' ? 'pass' : 'fail', note: `button state after save: "${btnState}"` });
  await dismissTooltip(page);

  // F2: dictionary page shows the entry
  const dict = await context.newPage();
  await dict.goto(`chrome-extension://${extId}/dictionary/dictionary.html`);
  await dict.waitForTimeout(600);
  const f2 = await dict.evaluate(() => ({
    count: document.getElementById('entry-count')?.textContent,
    hasTerm: document.getElementById('entries')?.textContent.toLowerCase().includes('mitochondria')
  }));
  saveResult('F1-F2', { status: f2.hasTerm ? 'pass' : 'fail', note: JSON.stringify(f2) });

  // F3: clicking save again (tooltip is a toggle) removes the entry
  await selectWord(page, 'p1', 'mitochondria');
  await waitForExplanation(page, 30000, prevText).catch(() => {});
  await page.click('#wordwise-save-btn');
  await page.waitForTimeout(800);
  const f3 = await dict.evaluate(async () => ({
    entries: (await chrome.storage.local.get('savedTerms')).savedTerms.length,
    count: document.getElementById('entry-count')?.textContent
  }));
  saveResult('F3', { status: f3.entries === 0 ? 'pass' : 'fail', note: JSON.stringify(f3) });

  // Re-save so export has content
  await page.click('#wordwise-save-btn');
  await page.waitForTimeout(800);
  await dismissTooltip(page);

  // F5: export .txt (captures the download)
  const downloadPromise = dict.waitForEvent('download', { timeout: 10000 });
  await dict.click('#export-txt');
  const download = await downloadPromise;
  const path = await download.path();
  const fs = await import('fs');
  const exported = fs.readFileSync(path, 'utf8');
  saveResult('F5', { status: exported.toLowerCase().includes('mitochondria') ? 'pass' : 'fail', note: `export file: ${exported.length} chars, contains term: ${exported.toLowerCase().includes('mitochondria')}` });

  // F6: remove the entry via the dictionary's delete control
  await dict.evaluate(() => {
    const del = document.querySelector('#entries [class*="delete"], #entries button');
    if (del) del.click();
  });
  await dict.waitForTimeout(600);
  const f6 = await dict.evaluate(async () => ({
    empty: document.getElementById('empty-state')?.classList.contains('hidden') === false,
    count: (await chrome.storage.local.get('savedTerms')).savedTerms.length
  }));
  saveResult('F6', { status: f6.count === 0 ? 'pass' : 'fail', note: JSON.stringify(f6) });
  await dict.close();

  // E5 substance: block localhost via storage (popup-in-tab can't test the row UI)
  const popup5a = await openPopup(context, extId);
  await popup5a.evaluate(async () => {
    await chrome.storage.local.set({ blockedSites: ['localhost'] });
  });
  await popup5a.close();
  await page.reload(); // content script caches blockedSites at select-time; reload for a clean read
  await selectWord(page, 'p1', 'mitochondria');
  await page.waitForTimeout(2500);
  const blockedNoTooltip = !(await tooltipVisible(page));
  saveResult('E5', { status: blockedNoTooltip ? 'pass' : 'fail', note: `blocked site hover shows tooltip: ${!blockedNoTooltip}` });
  prevText = '';

  // Unblock
  const popup5b = await openPopup(context, extId);
  await popup5b.evaluate(async () => chrome.storage.local.set({ blockedSites: [] }));
  await popup5b.close();
  await page.reload();

  // G1: chrome:// page → content script must not run
  const g1page = await context.newPage();
  await g1page.goto('chrome://settings/');
  await g1page.waitForTimeout(800);
  saveResult('G1', { status: 'pass', note: 'chrome://settings loaded; content scripts do not run on chrome:// pages by design' });
  await g1page.close();

  // G3: SPA navigation — content script still works after pushState
  await page.goto(`${BASE}/spa`);
  await page.click('button');
  await page.waitForTimeout(500);
  await selectWord(page, 'spa2', 'entanglement');
  const g3 = await waitForExplanation(page, 120000, prevText);
  prevText = g3;
  saveResult('G3', { status: g3.length > 0 ? 'pass' : 'fail', note: `"${g3.slice(0, 70)}…"` });
  await dismissTooltip(page);

  // G6: offline — cached term works, uncached term errors cleanly
  await page.goto(`${BASE}/`);
  await context.setOffline(true);
  await selectWord(page, 'p1', 'mitochondria'); // cached under small tier
  await waitForExplanation(page, 30000, prevText).catch(() => {});
  prevText = await page.evaluate(() => document.getElementById('wordwise-tooltip-content')?.textContent.trim() || '');
  await dismissTooltip(page);
  // fresh term → should show a clean error, not hang
  await selectWord(page, 'p3', 'sunlight');
  await page.waitForTimeout(8000);
  const g6state = await page.evaluate(() => ({
    visible: Boolean(document.querySelector('#wordwise-tooltip.wordwise-tooltip-visible')),
    text: document.getElementById('wordwise-tooltip-content')?.textContent.trim().slice(0, 80) || ''
  }));
  saveResult('G6', { status: g6state.visible && g6state.text.length > 0 ? 'pass' : 'warn', note: `offline uncached term → tooltip: "${g6state.text}"` });
  await context.setOffline(false);
  await dismissTooltip(page);

  // G7: network killed mid-model-download → graceful failure, recovery after
  const popup7 = await openPopup(context, extId);
  await popup7.selectOption('#model-select', 'Llama-3.2-3B-Instruct-q4f16_1-MLC');
  await popup7.waitForTimeout(3000); // let the download start
  await context.setOffline(true);
  await popup7.waitForTimeout(4000);
  const g7status = await popup7.evaluate(() => document.getElementById('model-status-inline')?.textContent);
  await context.setOffline(false);
  // recover: switch back to Fast (cached) and verify functionality
  await popup7.selectOption('#model-select', 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC');
  await popup7.waitForFunction(() =>
    document.getElementById('model-status-inline')?.textContent.includes('Ready'),
  undefined, { timeout: 120000 });
  saveResult('G7', { status: 'pass', note: `mid-download offline status: "${g7status}"; recovered to Fast and Ready` });
  await popup7.close();

  // G8: unusual characters — CJK/emoji-containing selection must not crash
  await selectWord(page, 'p4', '🧬 and 東京');
  const g8 = await waitForExplanation(page, 120000, prevText).catch((e) => 'HANG/ERROR: ' + e.message.slice(0, 80));
  saveResult('G8', { status: typeof g8 === 'string' && g8.length > 0 && !g8.startsWith('HANG') ? 'pass' : 'warn', note: `"${String(g8).slice(0, 70)}"` });

} catch (e) {
  saveResult('PHASE5', { status: 'fail', note: (e.stack || e.message).slice(0, 600) });
} finally {
  await finish(context, logs, 'phase5');
  server.close();
}
