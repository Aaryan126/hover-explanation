import test from 'node:test';
import assert from 'node:assert/strict';
import { createModelRetention, MODEL_IDLE_TIMEOUT_MS } from '../model-retention.js';

function setup() {
  let now = 0, nextId = 0;
  const timers = new Map();
  const state = { alive: false, releases: 0 };
  const retention = createModelRetention({
    keepAlive: () => { state.alive = true; },
    stopKeepAlive: () => { state.alive = false; },
    release: () => { state.releases++; },
    schedule: (fn, ms) => { timers.set(++nextId, { fn, at: now + ms }); return nextId; },
    cancel: id => timers.delete(id)
  });
  function advance(ms) {
    now += ms;
    for (const [id, timer] of timers) {
      if (timer.at <= now) { timers.delete(id); timer.fn(); }
    }
  }
  return { retention, state, advance };
}

test('stays lazy on startup; unloads exactly 30 idle minutes after use', () => {
  const { retention, state, advance } = setup();
  assert.equal(MODEL_IDLE_TIMEOUT_MS, 1800000);
  retention.configure(true);
  assert.equal(state.alive, false);
  const finish = retention.begin();
  finish();
  advance(1799999);
  assert.equal(state.releases, 0);
  assert.equal(state.alive, true);
  advance(1);
  assert.equal(state.releases, 1);
  assert.equal(state.alive, false);
});

test('new requests reset the full idle window', () => {
  const { retention, state, advance } = setup();
  retention.begin()();
  advance(1740000);
  retention.begin()();
  advance(60000);
  assert.equal(state.releases, 0);
  advance(1740000);
  assert.equal(state.releases, 1);
});

test('does not unload during long or overlapping operations', () => {
  const { retention, state, advance } = setup();
  const finishA = retention.begin(), finishB = retention.begin();
  advance(3600000);
  finishA();
  advance(3600000);
  assert.equal(state.releases, 0);
  finishB();
  finishB(); // Completion is idempotent.
  advance(1800000);
  assert.equal(state.releases, 1);
});

test('OFF cancels expiry; enabling it starts a fresh bounded window', () => {
  const { retention, state, advance } = setup();
  retention.begin()();
  retention.configure(false);
  advance(5400000);
  assert.equal(state.releases, 0);
  assert.equal(state.alive, true);
  retention.configure(true, true);
  advance(1800000);
  assert.equal(state.releases, 1);
  assert.equal(state.alive, false);
});

test('a request after unloading starts a new warm period', () => {
  const { retention, state, advance } = setup();
  retention.begin()();
  advance(1800000);
  retention.begin()();
  assert.equal(state.alive, true);
  advance(1800000);
  assert.equal(state.releases, 2);
});
