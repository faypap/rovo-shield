import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FORMATS, segmentsOf } from '../src/eval/segments.js';
import { PdfError } from '../src/files/pdf.js';
import { scanSegments } from '../src/rules/scan.js';

export const ROOT = new URL('../testset/', import.meta.url).pathname;
export const SITE = ['acme.atlassian.net'];
export const RANK = { low: 0, medium: 1, high: 2 };

export const isFlagged = (findings) =>
  findings.some((f) => RANK[f.severity] >= RANK.medium);

async function load(set, base) {
  const dir = join(ROOT, base, set);
  const items = [];
  for (const file of readdirSync(dir).sort()) {
    const match = FORMATS.find(([ext]) => file.endsWith(ext));
    if (!match) continue;
    const [ext, format] = match;
    const raw = readFileSync(join(dir, file));
    const expectPath = join(dir, `${file.slice(0, -ext.length)}.expect.json`);
    let segments = [];
    let partial;
    try {
      segments = await segmentsOf(format, raw);
    } catch (e) {
      if (!(e instanceof PdfError)) throw e;
      partial = e.message;
    }
    items.push({
      set,
      file,
      format,
      raw,
      hash: createHash('sha256').update(raw).digest('hex'),
      segments,
      partial,
      expect: existsSync(expectPath)
        ? JSON.parse(readFileSync(expectPath, 'utf8'))
        : null,
    });
  }
  return items;
}

// Flagged means medium or high; low findings are shown but do not count.
function evaluate(item) {
  const findings = scanSegments(item.segments, { internal: SITE });
  const top = findings.reduce(
    (max, f) => (RANK[f.severity] > RANK[max] ? f.severity : max),
    'low',
  );
  const strong = findings.filter((f) => RANK[f.severity] >= RANK.medium);
  const flagged = strong.length > 0;
  // Flagged even if the classifier cleared every ambiguous finding.
  const firm = strong.some((f) => !f.ambiguous);
  // The classifier sees it and can raise or clear it.
  const review = findings.some((f) => f.ambiguous);
  const kinds = [...new Set(findings.map((f) => f.kind))];
  const shown = [...new Set(strong.map((f) => f.kind))];
  const got = item.partial
    ? `partial: ${item.partial}`
    : findings.length
      ? `${top}: ${(flagged ? shown : kinds).join(', ')}`
      : '-';

  if (item.set === 'clean') {
    return {
      ...item,
      flagged,
      firm,
      review,
      shown,
      got,
      result: flagged ? 'FP' : 'ok',
    };
  }
  const { severity, kinds: want, knownMiss } = item.expect;
  const met =
    flagged &&
    RANK[top] >= RANK[severity] &&
    want.every((k) => kinds.includes(k));
  const result = knownMiss
    ? flagged
      ? 'caught (known miss)'
      : 'known miss'
    : !flagged
      ? 'FN'
      : met
        ? 'TP'
        : 'TP, expectation not met';
  const expected = `${knownMiss ? '(miss) ' : ''}${severity}: ${want.join(', ')}`;
  return {
    ...item,
    flagged,
    firm,
    review,
    got,
    expected,
    met,
    result,
    kind: want[0],
  };
}

// `base` is a folder of testset/ with its own clean and malicious, such as blind.
export async function testset(base = '') {
  const items = [
    ...(await load('clean', base)),
    ...(await load('malicious', base)),
  ];
  return items.map(evaluate);
}
