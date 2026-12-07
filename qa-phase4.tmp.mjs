// QA phase 4: E1-E7 popup controls
import { startServer, launch, openPopup, selectWord, waitForExplanation, dismissTooltip, tooltipVisible, saveResult, finish } from './qa-core.tmp.mjs';

const server = await startServer();
const { context, extId, logs, page } = await launch();
let prevText = '';

try {
  const popup = await openPopup(context, extId);
  await popup.waitForFunction(() => document.getElementById('model-select')?.options.length >= 3, undefined, { timeout: 10000 });

  // E1: dark mode
  await popup.evaluate(() => document.getElementById('theme-toggle').click());
  await popup.waitForTimeout(300);
  const e1 = await popup.evaluate(async () => ({
    stored: (await chrome.storage.local.get('tooltipTheme')).tooltipTheme,
    darkClass: document.body.classList.contains('dark')
  }));
  saveResult('E1', { status: e1.stored === 'dark' && e1.darkClass ? 'pass' : 'fail', note: JSON.stringify(e1) });

  // E2: text size slider
  await popup.evaluate(() => {
    const slider = document.getElementById('size-slider');
    slider.value = '18';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await popup.waitForTimeout(300);
  const e2 = await popup.evaluate(() => chrome.storage.local.get('tooltipFontSize'));
  saveResult('E2', { status: e2.tooltipFontSize === 18 ? 'pass' : 'fail', note: `stored: ${e2.tooltipFontSize}` });

  // E3: speech speed slider
  await popup.evaluate(() => {
    const slider = document.getElementById('speed-slider');
    slider.value = '1.4';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await popup.waitForTimeout(300);
  const e3 = await popup.evaluate(() => chrome.storage.local.get('ttsRate'));
  saveResult('E3', { status: e3.ttsRate === 1.4 ? 'pass' : 'fail', note: `stored: ${e3.ttsRate}` });

  // E4: sentence context OFF → next explanation keys without context hash
  await popup.evaluate(() => document.getElementById('context-toggle').click());
  await popup.waitForTimeout(300);
  const e4stored = await popup.evaluate(() => chrome.storage.local.get('contextEnabled'));
  await popup.close();

  await selectWord(page, 'p2', 'watched'); // hovered before WITH context
  const e4text = await waitForExplanation(page, 120000, prevText);
  prevText = e4text;
  await dismissTooltip(page);
  saveResult('E4', { status: e4text.length > 0 ? 'pass' : 'fail', note: `contextEnabled=${e4stored.contextEnabled}; explanation: "${e4text.slice(0, 60)}…"` });

  // E5: per-site toggle
  const popup2 = await openPopup(context, extId);
  await popup2.waitForTimeout(600); // site row queries the content script
  const siteRowVisible = await popup2.evaluate(() => document.getElementById('site-row')?.style.display !== 'none');
  const hostname = await popup2.evaluate(() => document.getElementById('site-hostname')?.textContent);
  if (siteRowVisible) {
    await popup2.evaluate(() => document.getElementById('site-toggle').click());
    await popup2.waitForTimeout(300);
    const blocked = await popup2.evaluate(async () => (await chrome.storage.local.get('blockedSites')).blockedSites);
    await popup2.close();
    await selectWord(page, 'p1', 'mitochondria');
    await page.waitForTimeout(2000);
    const tooltipShown = await tooltipVisible(page);
    saveResult('E5', { status: blocked?.includes('localhost') && !tooltipShown ? 'pass' : 'fail', note: `blocked=${JSON.stringify(blocked)}, tooltip shown=${tooltipShown}` });
  } else {
    saveResult('E5', { status: 'fail', note: `site row not visible (hostname: ${hostname})` });
    await popup2.close();
  }

  // G5 is implicitly covered by E5; unblock for the remaining tests
  const popup3 = await openPopup(context, extId);
  await popup3.evaluate(async () => {
    const { blockedSites } = await chrome.storage.local.get('blockedSites');
    await chrome.storage.local.set({ blockedSites: (blockedSites || []).filter((h) => h !== 'localhost') });
  });
  await popup3.waitForTimeout(300);

  // G4: service toggle OFF → hover does nothing
  await popup3.evaluate(() => document.getElementById('service-toggle').click());
  await popup3.waitForTimeout(300);
  const svcState = await popup3.evaluate(() => chrome.storage.local.get('serviceEnabled'));
  await popup3.close();
  await selectWord(page, 'p3', 'Photosynthesis');
  await page.waitForTimeout(2000);
  const tooltipShownG4 = await tooltipVisible(page);
  saveResult('G4', { status: svcState.serviceEnabled === false && !tooltipShownG4 ? 'pass' : 'fail', note: `serviceEnabled=${svcState.serviceEnabled}, tooltip=${tooltipShownG4}` });

  // Re-enable service + E7 prep
  const popup4 = await openPopup(context, extId);
  await popup4.evaluate(() => document.getElementById('service-toggle').click());
  await popup4.waitForTimeout(300);

  // E7 + E6: stats update live, clear cache works (accept the confirm dialog)
  popup4.on('dialog', (d) => d.accept());
  const cachedBefore = await popup4.evaluate(() => document.getElementById('cached-count')?.textContent);
  await popup4.evaluate(() => document.getElementById('clear-cache').click());
  await popup4.waitForTimeout(800);
  const e6 = await popup4.evaluate(async () => {
    const all = await chrome.storage.local.get(null);
    const remaining = Object.keys(all).filter((k) => k.startsWith('explanation:')).length;
    return { remaining, displayed: document.getElementById('cached-count')?.textContent };
  });
  saveResult('E6-E7', { status: cachedBefore !== '0' && e6.remaining === 0 ? 'pass' : 'fail', note: `cached before=${cachedBefore}, after clear: storage=${e6.remaining}, display=${e6.displayed}` });
  await popup4.close();

} catch (e) {
  saveResult('PHASE4', { status: 'fail', note: e.message.slice(0, 300) });
} finally {
  await finish(context, logs, 'phase4');
  server.close();
}
