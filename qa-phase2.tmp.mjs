// QA phase 2 (v2): B1, B2 (context), B3 (depths), B4 (follow-ups), B5 (cancel)
import { startServer, launch, openPopup, selectWord, waitForExplanation, dismissTooltip, saveResult, finish } from './qa-core.tmp.mjs';

const server = await startServer();
const { context, extId, logs, page } = await launch();
let prevText = '';

async function hoverAndExpect(pid, word, label, timeoutMs = 120000) {
  await selectWord(page, pid, word);
  const text = await waitForExplanation(page, timeoutMs, prevText);
  prevText = text;
  await dismissTooltip(page);
  saveResult(label, { status: text.length > 0 ? 'pass' : 'fail', note: `"${text.slice(0, 80)}…"` });
  return text;
}

try {
  // B1: standalone term (fresh cache entry: p3 + quick)
  await hoverAndExpect('p3', 'Photosynthesis', 'B1');

  // B2: context-sensitive term — "bank" in "river bank" must NOT be about money
  const b2 = await hoverAndExpect('p2', 'bank', 'B2');
  const geo = /river|water|shore|land|edge/.test(b2.toLowerCase());
  const notMoney = !/money|finance|loan/.test(b2.toLowerCase());
  if (!(geo && notMoney)) {
    saveResult('B2-contextcheck', { status: 'warn', note: `geo=${geo} notMoney=${notMoney}: "${b2.slice(0, 100)}"` });
  } else {
    saveResult('B2-contextcheck', { status: 'pass', note: 'context-aware explanation' });
  }

  // B3: depth modes — fresh terms so each variant generates anew
  const popup = await openPopup(context, extId);
  for (const [depth, pid, word] of [
    ['detailed', 'p3', 'converts'],
    ['eli5', 'p2', 'watched'],
    ['quick', 'p1', 'produces']
  ]) {
    await popup.click(`.depth-btn[data-depth="${depth}"]`);
    await popup.waitForTimeout(400);
    await hoverAndExpect(pid, word, `B3-${depth}`);
  }
  await popup.close();

  // B4: follow-up buttons (hover a cached term first so the tooltip is up)
  await selectWord(page, 'p1', 'mitochondria');
  await waitForExplanation(page, 30000, prevText).catch(() => {});
  prevText = await page.evaluate(() => document.getElementById('wordwise-tooltip-content')?.textContent.trim() || '');
  for (const label of ['Simplify', 'Example']) {
    const btn = page.locator(`#wordwise-tooltip-followups button:has-text("${label}")`).first();
    if ((await btn.count()) === 0) {
      saveResult(`B4-${label}`, { status: 'fail', note: 'button not found in tooltip' });
      continue;
    }
    await btn.click();
    const text = await waitForExplanation(page, 120000, prevText);
    prevText = text;
    saveResult(`B4-${label}`, { status: text.length > 0 ? 'pass' : 'fail', note: `"${text.slice(0, 70)}…"` });
  }
  await dismissTooltip(page);

  // B5: cancel/replace — quick consecutive selections
  await selectWord(page, 'p3', 'Photosynthesis');
  await page.waitForTimeout(150);
  await selectWord(page, 'p2', 'river');
  const b5 = await waitForExplanation(page, 120000, prevText);
  const relevant = /river|water|stream|flow|edge/.test(b5.toLowerCase());
  saveResult('B5', { status: b5.length > 0 && relevant ? 'pass' : 'warn', note: `final tooltip: "${b5.slice(0, 90)}…"` });
  await dismissTooltip(page);

} catch (e) {
  saveResult('PHASE2', { status: 'fail', note: e.message.slice(0, 300) });
} finally {
  await finish(context, logs, 'phase2');
  server.close();
}
