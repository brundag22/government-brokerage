import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};

const {
  isDemoMode,
  __setDemoModeForTests,
  probeBackendHealth,
  apiRequest,
  resetDemoData,
} = await import('../src/lib/api.js');

describe('Phase 1: explicit DEMO flag & no silent fallback', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    store.clear();
    __setDemoModeForTests(false);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    __setDemoModeForTests(null);
  });

  test('defaults to live mode (DEMO flag off)', () => {
    __setDemoModeForTests(null);
    assert.equal(isDemoMode(), false);
  });

  test('probeBackendHealth returns ok:false on network error and stays in live mode', async () => {
    const result = await probeBackendHealth({
      fetchImpl: async () => {
        throw new TypeError('Failed to fetch');
      },
    });
    assert.equal(result.ok, false);
    assert.equal(result.mode, 'live');
    assert.match(result.error, /cannot reach/i);
    assert.equal(isDemoMode(), false, 'must NEVER silently flip into demo mode');
  });

  test('probeBackendHealth returns ok:false on HTTP 500 and stays in live mode', async () => {
    const result = await probeBackendHealth({
      fetchImpl: async () => ({
        ok: false,
        status: 500,
        headers: { get: () => 'application/json' },
      }),
    });
    assert.equal(result.ok, false);
    assert.equal(result.mode, 'live');
    assert.match(result.error, /500/);
    assert.equal(isDemoMode(), false);
  });

  test('probeBackendHealth returns ok:false when static host returns HTML instead of JSON', async () => {
    const result = await probeBackendHealth({
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        headers: { get: () => 'text/html; charset=utf-8' },
        json: async () => { throw new Error('unexpected json'); },
      }),
    });
    assert.equal(result.ok, false);
    assert.equal(result.mode, 'live');
    assert.match(result.error, /not responding with json/i);
    assert.equal(isDemoMode(), false);
  });

  test('probeBackendHealth returns ok:true when live backend responds healthy', async () => {
    const result = await probeBackendHealth({
      fetchImpl: async (url) => {
        assert.equal(url, './api/health');
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({ ok: true }),
        };
      },
    });
    assert.deepEqual(result, { ok: true, mode: 'live', error: null });
    assert.equal(isDemoMode(), false);
  });

  test('apiRequest throws clear network error in live mode without touching localStorage demo DB', async () => {
    globalThis.fetch = async () => {
      throw new TypeError('NetworkError');
    };
    await assert.rejects(
      () => apiRequest('/api/setup/status'),
      (err) => err.isNetworkError === true && /cannot reach/i.test(err.message)
    );
    assert.equal(store.size, 0, 'must NOT seed or read localStorage demo database');
  });

  test('resetDemoData is blocked in live mode', () => {
    assert.throws(() => resetDemoData(), /disabled in live mode/i);
  });

  test('explicit DEMO flag activates demo mode without calling fetch', async () => {
    __setDemoModeForTests(true);
    let called = false;
    const result = await probeBackendHealth({
      fetchImpl: async () => {
        called = true;
        throw new Error('should not be called');
      },
    });
    assert.equal(called, false);
    assert.deepEqual(result, { ok: true, mode: 'demo', error: null });
    assert.equal(isDemoMode(), true);
  });
});
