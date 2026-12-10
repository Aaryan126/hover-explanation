import test from 'node:test';
import assert from 'node:assert/strict';
import { CHROME_PDF_ORIGIN, getNativeSelection } from '../pdf/native-selection.js';
import { isPdfResponse, registerPdfNavigation } from '../pdf-navigation.js';

test('reads and normalizes only native Chrome PDF selection replies', () => {
  const reply = { origin: CHROME_PDF_ORIGIN, data: { type: 'getSelectedTextReply', selectedText: ' Model\n Context  Protocol ' } };
  assert.equal(getNativeSelection(reply), 'Model Context Protocol');
  assert.equal(getNativeSelection({ ...reply, origin: 'https://example.com' }), null);
  assert.equal(getNativeSelection({ ...reply, data: { type: 'documentLoaded' } }), null);
  assert.equal(getNativeSelection({ ...reply, data: { type: 'getSelectedTextReply', selectedText: {} } }), null);
  assert.equal(getNativeSelection({ ...reply, data: { type: 'getSelectedTextReply', selectedText: '' } }), '');
});

test('detects online PDF responses without intercepting downloads or failures', () => {
  const pdf = { tabId: 1, statusCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/pdf' }] };
  assert.equal(isPdfResponse(pdf), true);
  assert.equal(isPdfResponse({ ...pdf, statusCode: 404 }), false);
  assert.equal(isPdfResponse({ ...pdf, tabId: -1 }), false);
  assert.equal(isPdfResponse({ ...pdf, responseHeaders: [...pdf.responseHeaders, { name: 'Content-Disposition', value: 'attachment; filename=paper.pdf' }] }), false);
});

test('routes local PDFs to the native host, preserves page fragments, respects disabled state', async () => {
  let navigate;
  let enabled = true;
  const updates = [];
  const url = 'file:///Downloads/Example.pdf#page=3';
  registerPdfNavigation({
    storage: { local: { get: async () => ({ serviceEnabled: enabled }) } },
    runtime: { getURL: path => `chrome-extension://test/${path}` },
    tabs: { get: async () => ({ url }), update: async (id, options) => updates.push(options.url) },
    webRequest: { onHeadersReceived: { addListener() {} } },
    webNavigation: { onCommitted: { addListener(fn) { navigate = fn; } } }
  });
  navigate({ tabId: 1, frameId: 0, url });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(updates[0], 'chrome-extension://test/pdf/native.html#' + encodeURIComponent(url));
  enabled = false;
  navigate({ tabId: 1, frameId: 0, url });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(updates.length, 1);
});
