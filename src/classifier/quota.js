import { randomUUID } from 'node:crypto';
import { kvs } from '@forge/kvs';

const DEFAULT_LIMIT = 50;
const TTL = { unit: 'DAYS', value: 2 };

// An unreadable limit becomes NaN, which allows no calls.
export const dailyLimit = () =>
  Number(process.env.LLM_DAILY_LIMIT ?? DEFAULT_LIMIT);

// KVS is scoped per installation and has no atomic increment. A plain counter would
// lose updates when triggers run in parallel, so each call claims a numbered slot and
// the counter only says where to start looking.
export async function claimCall(limit = dailyLimit(), now = new Date()) {
  const day = `llm:${now.toISOString().slice(0, 10)}`;
  const token = randomUUID();

  for (let n = (await kvs.get(day)) ?? 0; n < limit; n++) {
    const slot = `${day}:${n}`;
    let error;
    try {
      await kvs.set(slot, token, { ttl: TTL, keyPolicy: 'FAIL_IF_EXISTS' });
    } catch (e) {
      error = e;
    }
    // The docs do not say how a taken key is reported, so check who owns the slot.
    const owner = await kvs.get(slot);
    if (owner === token) {
      await kvs.set(day, n + 1, { ttl: TTL });
      return true;
    }
    if (owner === undefined) throw error ?? new Error(`slot ${slot} not saved`);
  }
  return false;
}
