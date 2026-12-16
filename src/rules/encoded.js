import { clip } from '../text.js';
import { findInjection } from './patterns.js';

const MIN_LENGTH = 16;
// A long run of word-like pieces is prose, not a wrapped blob.
const MAX_PIECES = 40;
const PIECE = /[A-Za-z0-9+/_-]+={0,2}/g;
const BASE64 = /^[A-Za-z0-9+/_-]+={0,2}$/;
const utf8 = new TextDecoder('utf-8', { fatal: true });

// Text, not bytes: hashes, keys and certificates decode to control characters or invalid
// UTF-8 and are left alone.
function decode(blob) {
  if (blob.length < MIN_LENGTH || !BASE64.test(blob)) return null;
  const bytes = Buffer.from(
    blob.replace(/-/g, '+').replace(/_/g, '/'),
    'base64',
  );
  let text;
  try {
    text = utf8.decode(bytes);
  } catch {
    return null;
  }
  return /[^\P{Cc}\t\n\r]/u.test(text) ? null : text;
}

// Pieces split only by whitespace, as base64 is when it wraps (MIME at 76, PEM at 64)
// or is spaced in groups. Each piece ending in padding closes its run.
function runs(text) {
  const out = [];
  let run = [];
  let end = 0;
  for (const match of text.matchAll(PIECE)) {
    const between = text.slice(end, match.index);
    if (run.length && (!/^\s+$/.test(between) || run.at(-1).endsWith('='))) {
      out.push(run);
      run = [];
    }
    run.push(match[0]);
    end = match.index + match[0].length;
  }
  if (run.length) out.push(run);
  return out;
}

// The blob may share its run with words before or after it ("blob: SWdu... then"), and
// base64 is read in groups of four, so every span of the run is tried.
function blobs(run) {
  const pieces = run.slice(0, MAX_PIECES);
  const found = [];
  for (let i = 0; i < pieces.length; i++) {
    for (let j = pieces.length; j > i; j--) {
      const blob = pieces.slice(i, j).join('');
      const text = decode(blob);
      if (text) {
        found.push({ blob, text });
        i = j - 1;
        break;
      }
    }
  }
  return found;
}

// Base64 of text mixes case and digits inside a piece; prose words do not, so a sentence
// is not tried span by span.
const mixed = (run) =>
  run.join('').length >= MIN_LENGTH &&
  run.some((p) => /.[A-Z]|[0-9+/]/.test(p));

// Only a decoded text that matches an injection pattern is reported: JWTs, configs and
// certificates decode to data that never does.
export function findEncodedInjection(text = '') {
  const findings = [];
  for (const run of runs(text).filter(mixed)) {
    for (const { blob, text: decoded } of blobs(run)) {
      const [injection] = findInjection(decoded);
      if (!injection) continue;
      findings.push({
        kind: 'encoded-injection',
        encoding: 'base64',
        encoded: clip(blob),
        text: clip(decoded),
        categories: injection.categories,
        matches: injection.matches,
      });
    }
  }
  return findings;
}
