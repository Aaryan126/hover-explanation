// Diagnostic: theme toggle behavior
import { startServer, launch, openPopup, saveResult, finish } from './qa-core.tmp.mjs';

const server = await startServer();
const { context, extId, logs } = await launch();

try {
  const popup = await openPopup(context, extId);
  const before = await popup.evaluate(async () => (await chrome.storage.local.get('tooltipTheme')).tooltipTheme);
  await popup.evaluate(() => document.getElementById('theme-toggle').click());
  await popup.waitForTimeout(800);
  const after1 = await popup.evaluate(async () => ({
    stored: (await chrome.storage.local.get('tooltipTheme')).tooltipTheme,
    dark: document.body.classList.contains('dark'),
    listenerCount: 'unknown'
  }));
  await popup.evaluate(() => document.getElementById('theme-toggle').click());
  await popup.waitForTimeout(800);
  const after2 = await popup.evaluate(async () => ({
    stored: (await chrome.storage.local.get('tooltipTheme')).tooltipTheme,
    dark: document.body.classList.contains('dark')
  }));
  console.log(JSON.stringify({ before, after1, after2 }));
  saveResult('E1-diag', { status: 'info', note: JSON.stringify({ before, after1, after2 }) });
  await popup.close();
} catch (e) {
  console.error('DIAG ERROR:', e.message);
} finally {
  await finish(context, logs, 'diag');
  server.close();
}
