import test from 'node:test';
import assert from 'node:assert/strict';
import { createCachedModelPreloader } from '../model-preload.js';

function setup(overrides = {}) {
  const state = { enabled: true, modelId: 'small', cached: true, loads: 0, checks: 0 };
  const preload = createCachedModelPreloader({
    getSelection: async () => ({ enabled: state.enabled, modelId: state.modelId }),
    hasModelInCache: async () => { state.checks++; return state.cached; },
    load: async () => { state.loads++; },
    ...overrides
  });
  return { state, preload };
}

test('preloads the cached selection, joining concurrent triggers', async () => {
  const { state, preload } = setup();
  const a = preload(), b = preload();
  assert.equal(a, b);
  assert.deepEqual(await Promise.all([a, b]), [true, true]);
  assert.equal(state.checks, 1);
  assert.equal(state.loads, 1);
});

test('never loads an uncached model or a disabled extension', async () => {
  const { state, preload } = setup();
  state.cached = false;
  assert.equal(await preload(), false);
  state.cached = true;
  state.enabled = false;
  assert.equal(await preload(), false);
  assert.equal(state.loads, 0);
  assert.equal(state.checks, 1);
});

test('rechecks the selected model and enabled setting after cache lookup', async () => {
  for (const change of [state => { state.modelId = 'large'; }, state => { state.enabled = false; }]) {
    const { state, preload } = setup({ hasModelInCache: async () => { change(state); return true; } });
    assert.equal(await preload(), false);
    assert.equal(state.loads, 0);
  }
});

test('allows retry after a failed load', async () => {
  let attempts = 0;
  const { preload } = setup({ load: async () => { if (++attempts === 1) throw new Error('GPU unavailable'); } });
  await assert.rejects(preload(), /GPU unavailable/);
  assert.equal(await preload(), true);
  assert.equal(attempts, 2);
});

test('a later popup opening can warm the model again after idle unloading', async () => {
  const { state, preload } = setup();
  await preload();
  await preload();
  assert.equal(state.loads, 2);
});
