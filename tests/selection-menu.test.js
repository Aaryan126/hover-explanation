import test from 'node:test';
import assert from 'node:assert/strict';
import { registerSelectionMenu, SELECTION_MENU_ID } from '../selection-menu.js';

function setup() {
  const state = { windows: [] };
  registerSelectionMenu({
    runtime: {
      onInstalled: { addListener(fn) { state.install = fn; } },
      getURL: path => `chrome-extension://test/${path}`
    },
    contextMenus: {
      removeAll(fn) { fn(); },
      create(menu) { state.menu = menu; },
      onClicked: { addListener(fn) { state.click = fn; } }
    },
    windows: { create(options) { state.windows.push(options); } }
  });
  return state;
}

test('registers a selection menu on installation or extension update', () => {
  const state = setup();
  state.install();
  assert.equal(state.menu.id, SELECTION_MENU_ID);
  assert.deepEqual(state.menu.contexts, ['selection']);
});

test('PDF selection and source survive URL encoding, including special characters', () => {
  const state = setup();
  const term = 'entropy & Δ # " <script>';
  state.click({ menuItemId: SELECTION_MENU_ID, selectionText: term,
    pageUrl: 'file:///paper.pdf#page=4' }, { title: 'Paper' });
  const window = state.windows[0];
  assert.equal(window.type, 'popup');
  const payload = JSON.parse(decodeURIComponent(new URL(window.url).hash.slice(1)));
  assert.deepEqual(payload, { term, url: 'file:///paper.pdf#page=4', title: 'Paper' });
});

test('ignores unrelated menu clicks and empty selections', () => {
  const state = setup();
  state.click({ menuItemId: 'other', selectionText: 'word' });
  state.click({ menuItemId: SELECTION_MENU_ID, selectionText: '  ' });
  assert.equal(state.windows.length, 0);
});

test('keeps the embedded PDF URL as the dictionary source', () => {
  const state = setup();
  state.click({ menuItemId: SELECTION_MENU_ID, selectionText: 'word',
    frameUrl: 'https://example.com/paper.pdf', pageUrl: 'https://example.com/' });
  const payload = JSON.parse(decodeURIComponent(new URL(state.windows[0].url).hash.slice(1)));
  assert.equal(payload.url, 'https://example.com/paper.pdf');
});
