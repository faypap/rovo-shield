import { beforeEach, expect, test, vi } from 'vitest';

const store = new Map();
vi.mock('@forge/kvs', () => ({
  kvs: {
    get: async (key) => store.get(key),
    set: async (key, value, { keyPolicy } = {}) => {
      if (keyPolicy === 'FAIL_IF_EXISTS' && store.has(key)) {
        throw new Error('exists');
      }
      store.set(key, value);
    },
    delete: async (key) => void store.delete(key),
  },
}));
const { withLock } = await import('./claim.js');

const at = (minutes) => new Date(Date.UTC(2026, 11, 11, 10, minutes));

beforeEach(() => store.clear());

test('a held lock is skipped and released at the end', async () => {
  const inner = vi.fn();
  await withLock('lock', () => withLock('lock', inner, at(1)), at(0));
  expect(inner).not.toHaveBeenCalled();
  expect(await withLock('lock', async () => 'ran', at(1))).toBe('ran');
});

test('an error releases the lock', async () => {
  const fail = async () => {
    throw new Error('down');
  };
  await expect(withLock('lock', fail, at(0))).rejects.toThrow('down');
  expect(store.size).toBe(0);
});

test('a lock left behind is ignored after five minutes', async () => {
  store.set('lock', `${at(0).toISOString()} someone`);
  expect(await withLock('lock', async () => 'ran', at(4))).toBeUndefined();
  expect(await withLock('lock', async () => 'ran', at(6))).toBe('ran');
});
