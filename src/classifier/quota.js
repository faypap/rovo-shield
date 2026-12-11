import { claimDaily } from '../claim.js';

const DEFAULT_LIMIT = 50;

// An unreadable limit becomes NaN, which allows no calls.
export const dailyLimit = () =>
  Number(process.env.LLM_DAILY_LIMIT ?? DEFAULT_LIMIT);

export const claimCall = (limit = dailyLimit(), now) =>
  claimDaily('llm', limit, now);
