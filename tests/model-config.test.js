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
  resolveModelId,
  readPhysicalMemoryGb
} from '../model-config.js';

// A device with more than 8 GiB of physical memory
const GOOD_ENV = {
  memoryGb: 16,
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

describe('default model (detectDefaultModelId)', () => {
  test('uses Fast at or below 8 GiB and Balanced above it', async () => {
    for (const memoryGb of [2, 4, 6, 8]) {
      assert.equal(await detectDefaultModelId({ memoryGb }), getModelByTier('small').id);
    }
    for (const memoryGb of [12, 16, 24, 32, 64]) {
      assert.equal(await detectDefaultModelId({ memoryGb }), getModelByTier('medium').id);
    }
  });

  test('unknown or invalid memory conservatively selects Fast', async () => {
    for (const memoryGb of [undefined, null, NaN, Infinity, 0, -1, '16']) {
      assert.equal(await detectDefaultModelId({ memoryGb }), getModelByTier('small').id);
    }
    assert.equal(await detectDefaultModelId(), getModelByTier('small').id);
  });

  test('physical memory reader handles valid capacity, missing APIs, and failures', async () => {
    assert.equal(await readPhysicalMemoryGb({ getInfo: async () => ({ capacity: 16 * 1024 ** 3 }) }), 16);
    for (const capacity of [undefined, NaN, Infinity, 0, -1, '16000000000']) {
      assert.equal(await readPhysicalMemoryGb({ getInfo: async () => ({ capacity }) }), null);
    }
    assert.equal(await readPhysicalMemoryGb({}), null);
    assert.equal(await readPhysicalMemoryGb({ getInfo: async () => { throw new Error('Unavailable'); } }), null);
  });

  test('free memory does not change the default for a given device', async () => {
    assert.equal(await detectDefaultModelId({ memoryGb: 16, availableGb: 1 }), getModelByTier('medium').id);
    assert.equal(await detectDefaultModelId({ memoryGb: 8, availableGb: 7 }), getModelByTier('small').id);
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
    const weakEnv = { ...GOOD_ENV, memoryGb: 2 };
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
