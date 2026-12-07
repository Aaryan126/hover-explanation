// Unit tests for model-config.js — model registry and capability gating.
// Run with: npm test
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  MODELS,
  MODEL_STORAGE_KEY,
  getModelById,
  getModelByTier,
  detectDefaultModelId,
  resolveModelId
} from '../model-config.js';

// A capable device: >= 8 GB RAM, many cores, real GPU
const GOOD_ENV = {
  deviceMemory: 8,
  cores: 10,
  hasGpu: true,
  isFallbackAdapter: false
};

describe('model registry', () => {
  test('contains exactly the three selectable tiers', () => {
    assert.deepEqual(MODELS.map((m) => m.tier), ['small', 'medium', 'large']);
  });

  test('getModelById returns the model for a valid id', () => {
    const model = getModelById('Qwen2.5-1.5B-Instruct-q4f16_1-MLC');
    assert.equal(model.tier, 'medium');
    assert.equal(model.label, 'Balanced');
  });

  test('getModelById is case-sensitive and returns null for unknown ids', () => {
    assert.equal(getModelById('qwen2.5-1.5b-instruct-q4f16_1-mlc'), null);
    assert.equal(getModelById('does-not-exist'), null);
    assert.equal(getModelById(''), null);
  });

  test('getModelByTier returns each tier and null for unknown tiers', () => {
    assert.equal(getModelByTier('small').params, '0.5B');
    assert.equal(getModelByTier('large').params, '3B');
    assert.equal(getModelByTier('huge'), null);
  });

  test('every model has the fields the popup needs', () => {
    for (const model of MODELS) {
      assert.equal(typeof model.id, 'string', 'id');
      assert.equal(typeof model.name, 'string', 'name');
      assert.equal(typeof model.label, 'string', 'label');
      assert.equal(typeof model.params, 'string', 'params');
      assert.equal(typeof model.sizeMb, 'number', 'sizeMb');
      assert.ok(model.sizeMb > 0, 'sizeMb must be positive');
      assert.equal(typeof model.description, 'string', 'description');
    }
  });

  test('storage key is stable (renaming it would orphan user choices)', () => {
    assert.equal(MODEL_STORAGE_KEY, 'selectedModelId');
  });
});

describe('capability gating (detectDefaultModelId)', () => {
  test('capable device gets the medium (Balanced) default', async () => {
    assert.equal(await detectDefaultModelId(GOOD_ENV), getModelByTier('medium').id);
  });

  test('low memory (< 8 GB) downgrades to small', async () => {
    assert.equal(
      await detectDefaultModelId({ ...GOOD_ENV, deviceMemory: 4 }),
      getModelByTier('small').id
    );
  });

  test('low CPU core count downgrades to small', async () => {
    assert.equal(
      await detectDefaultModelId({ ...GOOD_ENV, cores: 4 }),
      getModelByTier('small').id
    );
  });

  test('missing WebGPU support downgrades to small', async () => {
    assert.equal(
      await detectDefaultModelId({ ...GOOD_ENV, hasGpu: false }),
      getModelByTier('small').id
    );
  });

  test('software-only GPU (fallback adapter) downgrades to small', async () => {
    assert.equal(
      await detectDefaultModelId({ ...GOOD_ENV, isFallbackAdapter: true }),
      getModelByTier('small').id
    );
  });

  test('unknown capability values do NOT downgrade (probe-failure semantics)', async () => {
    assert.equal(
      await detectDefaultModelId({ deviceMemory: null, cores: null, hasGpu: undefined, isFallbackAdapter: false }),
      getModelByTier('medium').id
    );
  });

  test('gating only lowers the default — never above medium', async () => {
    // Even a great device gets medium by default, not large
    assert.notEqual(await detectDefaultModelId(GOOD_ENV), getModelByTier('large').id);
  });
});

describe('model resolution (resolveModelId)', () => {
  test('a valid stored choice always wins over detection', async () => {
    assert.equal(
      await resolveModelId('Llama-3.2-3B-Instruct-q4f16_1-MLC', GOOD_ENV),
      'Llama-3.2-3B-Instruct-q4f16_1-MLC'
    );
  });

  test('a valid stored choice wins even on weak devices (gating is default-only)', async () => {
    const weakEnv = { ...GOOD_ENV, deviceMemory: 2 };
    assert.equal(
      await resolveModelId('Qwen2.5-1.5B-Instruct-q4f16_1-MLC', weakEnv),
      'Qwen2.5-1.5B-Instruct-q4f16_1-MLC'
    );
  });

  test('invalid or missing stored choice falls back to detection', async () => {
    const expected = await detectDefaultModelId(GOOD_ENV);
    assert.equal(await resolveModelId('bogus-id', GOOD_ENV), expected);
    assert.equal(await resolveModelId(null, GOOD_ENV), expected);
    assert.equal(await resolveModelId(undefined, GOOD_ENV), expected);
    assert.equal(await resolveModelId('', GOOD_ENV), expected);
  });
});
