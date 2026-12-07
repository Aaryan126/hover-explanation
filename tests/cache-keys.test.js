// Unit tests for cache-keys.js — explanation cache key building and expiry.
// Run with: npm test
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  CACHE_PREFIX,
  CACHE_EXPIRY_DAYS,
  getCacheKey,
  isCacheEntryExpired
} from '../cache-keys.js';

describe('cache keys (getCacheKey)', () => {
  test('basic key shape: prefix + lowercased term + variant + tier', () => {
    assert.equal(
      getCacheKey('Photosynthesis', null, 'quick', 'medium'),
      CACHE_PREFIX + 'photosynthesis:quick:medium'
    );
  });

  test('terms are lowercased so casing does not split the cache', () => {
    assert.equal(getCacheKey('DNA', null, 'quick', 'medium'), getCacheKey('dna', null, 'quick', 'medium'));
  });

  test('different style variants produce different keys', () => {
    const keys = new Set([
      getCacheKey('mitosis', null, 'quick', 'medium'),
      getCacheKey('mitosis', null, 'detailed', 'medium'),
      getCacheKey('mitosis', null, 'eli5', 'medium'),
      getCacheKey('mitosis', null, 'fu-simplify', 'medium')
    ]);
    assert.equal(keys.size, 4);
  });

  test('different model tiers produce different keys (model switch never serves stale answers)', () => {
    const keys = new Set([
      getCacheKey('mitosis', null, 'quick', 'small'),
      getCacheKey('mitosis', null, 'quick', 'medium'),
      getCacheKey('mitosis', null, 'quick', 'large')
    ]);
    assert.equal(keys.size, 3);
  });

  test('different sentence contexts produce different keys for the same term', () => {
    const keyA = getCacheKey('bank', 'I sat by the river bank', 'quick', 'medium');
    const keyB = getCacheKey('bank', 'I visited the bank manager', 'quick', 'medium');
    assert.notEqual(keyA, keyB);
  });

  test('same context produces the same key (cache hits work)', () => {
    const context = 'The mitochondria is the powerhouse of the cell';
    assert.equal(
      getCacheKey('mitochondria', context, 'quick', 'medium'),
      getCacheKey('mitochondria', context, 'quick', 'medium')
    );
  });

  test('empty/missing context and variant/tier fall back to defaults', () => {
    assert.equal(
      getCacheKey('term', '', 'quick', 'medium'),
      getCacheKey('term', undefined, undefined, undefined)
    );
  });

  test('empty term is handled without crashing', () => {
    assert.equal(getCacheKey('', null, 'quick', 'medium'), CACHE_PREFIX + ':quick:medium');
    assert.equal(getCacheKey(null, null, 'quick', 'medium'), CACHE_PREFIX + ':quick:medium');
  });

  test('keys start with the shared prefix (clear-cache relies on it)', () => {
    assert.ok(getCacheKey('anything', 'context', 'eli5', 'large').startsWith(CACHE_PREFIX));
  });
});

describe('cache expiry (isCacheEntryExpired)', () => {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const now = 1_800_000_000_000;

  test('fresh entries are not expired', () => {
    assert.equal(isCacheEntryExpired({ text: 'hi', timestamp: now - 1 * DAY_MS }, now), false);
  });

  test('entries older than the expiry window are expired', () => {
    assert.equal(isCacheEntryExpired({ text: 'hi', timestamp: now - 8 * DAY_MS }, now), true);
  });

  test(`entries exactly at the ${CACHE_EXPIRY_DAYS}-day boundary are still fresh`, () => {
    assert.equal(isCacheEntryExpired({ text: 'hi', timestamp: now - CACHE_EXPIRY_DAYS * DAY_MS }, now), false);
  });

  test('malformed entries are treated as expired (defensive)', () => {
    assert.equal(isCacheEntryExpired(null, now), true);
    assert.equal(isCacheEntryExpired(undefined, now), true);
    assert.equal(isCacheEntryExpired({ text: 'hi' }, now), true);
    assert.equal(isCacheEntryExpired({ text: 'hi', timestamp: 'not-a-number' }, now), true);
  });
});
