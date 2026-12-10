import { randomBytes } from 'node:crypto';
import { chat } from '@forge/llm';
import { buildMessages } from './prompt.js';
import { claimCall } from './quota.js';
import { parseVerdict, unsure } from './verdict.js';

const MODEL = 'claude-haiku-5-5';
const MAX_INPUT = 20_000;
const TIMEOUT_MS = 15_000;
const BLOCKED = 'FORGE_LLMS_MODEL_PROMPT_DISALLOWED';

function withTimeout(promise) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })),
      TIMEOUT_MS,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const textOf = (content) =>
  typeof content === 'string'
    ? content
    : (content ?? []).map((part) => part.text ?? '').join('');

// Shown in the panel, so only a short plain label gets through, never the full message.
const blockedReason = (message) =>
  message?.match(/prompt disallowed: ([\w /-]{1,60})$/)?.[1] ?? 'unknown';

// Never throws. Without a call the result has `skipped` and only the rules count.
// The raw reply and error messages can quote the attacker, so they need `debug`.
export async function classify(text, { debug = false } = {}) {
  // Cutting the text would let padding hide an attack behind a benign verdict.
  if (text.length > MAX_INPUT) {
    return { ...unsure('too long'), skipped: 'too long' };
  }

  try {
    if (!(await claimCall())) {
      return { ...unsure('daily limit'), skipped: 'daily limit' };
    }
  } catch (e) {
    return {
      ...unsure('quota error'),
      skipped: 'quota error',
      error: {
        name: e.name,
        code: e.code,
        ...(debug && { message: e.message }),
      },
    };
  }

  const started = Date.now();
  try {
    const res = await withTimeout(
      chat({
        model: MODEL,
        messages: buildMessages(text, randomBytes(16).toString('hex')),
        max_completion_tokens: 800,
      }),
    );
    const choice = res.choices?.[0];
    const raw = textOf(choice?.message?.content);
    return {
      ...parseVerdict(raw, text),
      ms: Date.now() - started,
      usage: res.usage,
      finish: choice?.finish_reason,
      ...(debug && { raw }),
    };
  } catch (e) {
    const { name, message, code, status } = e;
    // A block says nothing we can verify, so it must not change the rules' severity.
    const blocked = code === BLOCKED;
    return {
      ...unsure(blocked ? 'blocked' : 'llm error'),
      ...(blocked && {
        blocked: 'moderation',
        blockedReason: blockedReason(message),
      }),
      ms: Date.now() - started,
      error: { name, code, status, ...(debug && { message }) },
    };
  }
}
