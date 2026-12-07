// Unit tests for explanation-styles.js — prompt style variants.
// Run with: npm test
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEPTH_STYLES,
  FOLLOWUP_STYLES,
  DEFAULT_DEPTH,
  getDepthStyle,
  getFollowupStyle
} from '../explanation-styles.js';

describe('depth styles', () => {
  test('every popup depth mode resolves to a style', () => {
    for (const depth of ['quick', 'detailed', 'eli5']) {
      const style = getDepthStyle(depth);
      assert.equal(typeof style.instruction, 'string');
      assert.ok(style.instruction.length > 0, `${depth} needs an instruction`);
      assert.equal(typeof style.maxTokens, 'number');
      assert.ok(style.maxTokens > 0, `${depth} needs a positive maxTokens`);
    }
  });

  test('unknown depth falls back to the default (never undefined)', () => {
    const fallback = getDepthStyle('bogus');
    assert.deepEqual(fallback, getDepthStyle(DEFAULT_DEPTH));
    assert.deepEqual(getDepthStyle(undefined), getDepthStyle(DEFAULT_DEPTH));
  });

  test('detailed mode allows more tokens than quick mode', () => {
    assert.ok(getDepthStyle('detailed').maxTokens > getDepthStyle('quick').maxTokens);
  });
});

describe('follow-up styles', () => {
  test('every follow-up action resolves to a style', () => {
    for (const followup of ['simplify', 'example', 'more']) {
      const style = getFollowupStyle(followup);
      assert.ok(style, `missing style for "${followup}"`);
      assert.equal(typeof style.instruction, 'string');
      assert.ok(style.instruction.length > 0);
    }
  });

  test('unknown follow-up returns null (background handles it as an error)', () => {
    assert.equal(getFollowupStyle('bogus'), null);
    assert.equal(getFollowupStyle(undefined), null);
  });
});

describe('style registry integrity', () => {
  test('default depth points at an existing style', () => {
    assert.ok(DEPTH_STYLES[DEFAULT_DEPTH]);
  });

  test('no style has an empty instruction (would corrupt the prompt)', () => {
    const all = [...Object.values(DEPTH_STYLES), ...Object.values(FOLLOWUP_STYLES)];
    for (const style of all) {
      assert.ok(style.instruction.trim().length > 0);
    }
  });
});
