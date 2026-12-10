import { CHROME_PDF_ORIGIN, getNativeSelection } from './native-selection.js';
import { createSelectionLocator } from './native-position.js';

const viewer = document.getElementById('native-pdf');
const status = document.getElementById('pdf-status');
let previousText = '';
let blobUrl;
const locator = createSelectionLocator();
let selectionVersion = 0;
let viewportTimer;

// This is Chrome's own PDF embed messaging API. A blob created here gives
// the PDF our origin, which Chrome requires before returning selected text.
window.addEventListener('message', event => {
  if (event.origin === CHROME_PDF_ORIGIN && event.data?.type === 'viewport') {
    locator.setViewport(event.data);
    clearTimeout(viewportTimer);
    if (!previousText) viewportTimer = setTimeout(() => locator.remember(), 250);
  }
  if (event.origin === CHROME_PDF_ORIGIN && event.data?.type === 'documentLoaded') {
    status.hidden = event.data.load_state === 'success';
    if (!status.hidden) status.textContent = 'Chrome could not display this PDF.';
    else locator.remember();
  }
  const text = getNativeSelection(event);
  if (text === null) return;
  if (!text) {
    // Plugin clicks do not bubble into the host document. An empty native
    // selection with focus back in the embed is our click-away signal.
    if (document.activeElement === viewer) {
      document.dispatchEvent(new Event('wordwise-native-clear'));
    }
    if (previousText) {
      previousText = '';
      ++selectionVersion; // Discard a position lookup still in flight.
      locator.remember();
    }
    return;
  }
  if (text === previousText) return;
  previousText = text;
  const version = ++selectionVersion;
  if (text) {
    locator.locate().then(position => {
      if (version === selectionVersion) document.dispatchEvent(new CustomEvent('wordwise-native-selection', { detail: { text, position } }));
    }).catch(error => console.error('[Explain It] Could not locate PDF highlight:', error));
  }
});

const poll = setInterval(() => {
  if (!document.hidden && typeof viewer.postMessage === 'function') {
    viewer.postMessage({ type: 'getSelectedText' });
  }
// Native plugin clicks do not bubble to the host. Keep this lightweight
// text query frequent enough that click-away dismissal feels immediate.
}, 50);

window.addEventListener('pagehide', () => {
  clearInterval(poll);
  clearTimeout(viewportTimer);
  if (blobUrl) URL.revokeObjectURL(blobUrl);
});

try {
  const source = new URL(decodeURIComponent(location.hash.slice(1)));
  if (!['http:', 'https:', 'file:'].includes(source.protocol)) throw new Error('Unsupported PDF URL');
  document.body.dataset.pdfSource = source.href;
  const response = await fetch(source.href, { credentials: 'include' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const pdf = new Blob([await response.arrayBuffer()], { type: 'application/pdf' });
  blobUrl = URL.createObjectURL(pdf);
  viewer.src = blobUrl + source.hash;
  document.title = decodeURIComponent(source.pathname.split('/').pop() || 'PDF');
} catch (error) {
  status.textContent = `Could not open PDF: ${error.message}. For a local file, enable “Allow access to file URLs” in the extension’s details at chrome://extensions, then reopen it.`;
}
