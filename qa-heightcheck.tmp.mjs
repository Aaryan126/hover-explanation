// Measure popup height vs Chrome's 600px cap
import { startServer, launch, openPopup, finish } from './qa-core.tmp.mjs';
const server = await startServer();
const { context, extId, logs } = await launch();
try {
  const popup = await openPopup(context, extId);
  const m = await popup.evaluate(() => ({
    contentHeight: document.querySelector('.container').offsetHeight,
    fitsChrome: document.querySelector('.container').offsetHeight <= 600
  }));
  console.log(JSON.stringify(m));
} catch (e) {
  console.error('ERROR:', e.message);
} finally {
  await finish(context, logs, 'heightcheck');
  await context.close();
  server.close();
}
