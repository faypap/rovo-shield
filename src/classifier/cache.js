import { createHash } from 'node:crypto';
import { kvs } from '@forge/kvs';
import { buildMessages, MODEL } from './prompt.js';

const VERDICT_TTL = { unit: 'DAYS', value: 30 };
// Moderation is not deterministic, so a blocked text gets another try the next day.
const BLOCKED_TTL = { unit: 'DAYS', value: 1 };

// The model and prompt are part of the hash, so changing either asks again.
const keyOf = (text) =>
  `verdict:${createHash('sha256')
    .update(JSON.stringify([MODEL, buildMessages(text, '')]))
    .digest('hex')}`;

// The cache only saves money: when KVS fails the scan goes on without it.
export async function readVerdict(text) {
  try {
    return await kvs.get(keyOf(text));
  } catch {
    return undefined;
  }
}

export async function saveVerdict(text, result) {
  const { verdict, confidence, category, excerpt, explanation } = result;
  const { blocked, blockedReason, rejected } = result;
  // Timeouts, invalid replies and skipped calls were never judged.
  if (rejected && !blocked) return;

  const value = { verdict, confidence, category, excerpt, explanation };
  if (blocked) Object.assign(value, { blocked, blockedReason });
  const ttl = blocked ? BLOCKED_TTL : VERDICT_TTL;
  try {
    await kvs.set(keyOf(text), value, { ttl });
  } catch {
    // The next scan asks again.
  }
}
