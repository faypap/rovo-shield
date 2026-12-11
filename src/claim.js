import { randomUUID } from 'node:crypto';
import { kvs } from '@forge/kvs';

const TTL = { unit: 'DAYS', value: 2 };
const STALE_MS = 5 * 60 * 1000;

// Only one caller gets a key. The value says when it was taken and by whom.
async function claimKey(key, now) {
  const token = `${now.toISOString()} ${randomUUID()}`;
  let error;
  try {
    await kvs.set(key, token, { ttl: TTL, keyPolicy: 'FAIL_IF_EXISTS' });
  } catch (e) {
    error = e;
  }
  // The docs do not say how a taken key is reported, so check who owns it.
  const owner = await kvs.get(key);
  if (owner === undefined) throw error ?? new Error(`${key} not saved`);
  return owner === token;
}

// KVS is scoped per installation and has no atomic increment. A plain counter would
// lose updates when triggers run in parallel, so each call claims a numbered slot and
// the counter only says where to start looking.
export async function claimDaily(name, limit, now = new Date()) {
  const day = `${name}:${now.toISOString().slice(0, 10)}`;
  for (let n = (await kvs.get(day)) ?? 0; n < limit; n++) {
    if (await claimKey(`${day}:${n}`, now)) {
      await kvs.set(day, n + 1, { ttl: TTL });
      return true;
    }
  }
  return false;
}

// Runs `fn` unless another invocation is running it now. A function that was killed
// leaves its lock behind, so an old one is ignored.
export async function withLock(key, fn, now = new Date()) {
  const held = await kvs.get(key);
  if (held && now - new Date(held.split(' ')[0]) > STALE_MS) {
    await kvs.delete(key);
  }
  if (!(await claimKey(key, now))) return undefined;
  try {
    return await fn();
  } finally {
    await kvs.delete(key);
  }
}
