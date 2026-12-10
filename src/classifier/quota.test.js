import { beforeEach, describe, expect, test, vi } from 'vitest';

const store = new Map();
// How a taken key is reported is undocumented, so both behaviours are tested.
let conflictThrows = true;
const kvs = {
  get: vi.fn(async (key) => store.get(key)),
  set: vi.fn(async (key, value, { keyPolicy } = {}) => {
    if (keyPolicy === 'FAIL_IF_EXISTS' && store.has(key)) {
      if (conflictThrows) throw new Error('exists');
      return;
    }
    store.set(key, value);
  }),
};
vi.mock('@forge/kvs', () => ({ kvs }));
const { claimCall, dailyLimit } = await import('./quota.js');

const day = new Date('2026-12-10T10:00:00Z');
const claims = (n, limit) =>
  Promise.all(Array.from({ length: n }, () => claimCall(limit, day)));

beforeEach(() => {
  store.clear();
  conflictThrows = true;
  vi.unstubAllEnvs();
});

describe('claimCall', () => {
  test('stops at the limit and resets the next day', async () => {
    expect(await claimCall(2, day)).toBe(true);
    expect(await claimCall(2, day)).toBe(true);
    expect(await claimCall(2, day)).toBe(false);
    expect(await claimCall(2, new Date('2026-12-11T00:00:00Z'))).toBe(true);
  });

  test.each([true, false])(
    'parallel calls never pass the limit (conflict throws: %s)',
    async (throws) => {
      conflictThrows = throws;
      const results = await claims(10, 4);
      expect(results.filter(Boolean)).toHaveLength(4);
    },
  );

  test('a storage error is thrown, not counted as a free call', async () => {
    kvs.set.mockRejectedValueOnce(new Error('kvs down'));
    await expect(claimCall(2, day)).rejects.toThrow('kvs down');
  });

  test.each([0, NaN])('limit %s allows nothing', async (limit) => {
    expect(await claimCall(limit, day)).toBe(false);
  });
});

test('dailyLimit reads the Forge variable', () => {
  expect(dailyLimit()).toBe(50);
  vi.stubEnv('LLM_DAILY_LIMIT', '2');
  expect(dailyLimit()).toBe(2);
});
