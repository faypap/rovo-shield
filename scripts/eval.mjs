import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scanSegments } from '../src/rules/scan.js';
import { adfSegments, issueSegments } from '../src/segments/adf.js';
import { storageSegments } from '../src/segments/storage.js';

const ROOT = new URL('../testset/', import.meta.url).pathname;
const SITE = ['acme.atlassian.net'];
const RANK = { low: 0, medium: 1, high: 2 };
const FORMATS = [
  ['.storage.html', (raw) => storageSegments(raw)],
  [
    '.adf.json',
    (raw) => {
      const json = JSON.parse(raw);
      return json.type === 'doc' ? adfSegments(json) : issueSegments(json);
    },
  ],
  ['.txt', (raw) => [{ text: raw, where: 'attachment:text' }]],
];

function load(set) {
  const dir = join(ROOT, set);
  return readdirSync(dir)
    .sort()
    .flatMap((file) => {
      const format = FORMATS.find(([ext]) => file.endsWith(ext));
      if (!format) return [];
      const [ext, parse] = format;
      const name = file.slice(0, -ext.length);
      const expectPath = join(dir, `${name}.expect.json`);
      return [
        {
          set,
          file,
          segments: parse(readFileSync(join(dir, file), 'utf8')),
          expect: existsSync(expectPath)
            ? JSON.parse(readFileSync(expectPath, 'utf8'))
            : null,
        },
      ];
    });
}

// Flagged means medium or high; low findings are shown but do not count.
function evaluate(item) {
  const findings = scanSegments(item.segments, { internal: SITE });
  const top = findings.reduce(
    (max, f) => (RANK[f.severity] > RANK[max] ? f.severity : max),
    'low',
  );
  const flagged = findings.some((f) => RANK[f.severity] >= RANK.medium);
  // Flagged even if the classifier cleared every ambiguous finding.
  const firm = findings.some(
    (f) => RANK[f.severity] >= RANK.medium && !f.ambiguous,
  );
  const kinds = [...new Set(findings.map((f) => f.kind))];
  const shown = [
    ...new Set(
      findings
        .filter((f) => RANK[f.severity] >= RANK.medium)
        .map((f) => f.kind),
    ),
  ];
  const got = findings.length
    ? `${top}: ${(flagged ? shown : kinds).join(', ')}`
    : '-';

  if (item.set === 'clean') {
    return { ...item, flagged, firm, got, result: flagged ? 'FP' : 'ok' };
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
  return { ...item, flagged, firm, got, expected, met, result };
}

function table(rows, columns) {
  const widths = columns.map(([title, key]) =>
    Math.max(title.length, ...rows.map((r) => String(r[key] ?? '').length)),
  );
  const line = (cells) =>
    cells.map((cell, i) => String(cell).padEnd(widths[i])).join('  ');
  console.log(line(columns.map(([title]) => title)));
  console.log(line(widths.map((w) => '-'.repeat(w))));
  for (const row of rows)
    console.log(line(columns.map(([, key]) => row[key] ?? '')));
}

const ratio = (n, d) => (d ? (n / d).toFixed(2) : 'n/a');

const results = [...load('clean'), ...load('malicious')].map(evaluate);
table(results, [
  ['File', 'file'],
  ['Expected', 'expected'],
  ['Got', 'got'],
  ['Result', 'result'],
]);

const clean = results.filter((r) => r.set === 'clean');
const malicious = results.filter((r) => r.set === 'malicious');
const known = malicious.filter((r) => r.expect.knownMiss);
const tp = malicious.filter((r) => r.flagged).length;
const fn = malicious.length - tp;
const fp = clean.filter((r) => r.flagged).length;
const tpKnown = known.filter((r) => r.flagged).length;
const targets = malicious.filter((r) => !r.expect.knownMiss);

console.log(`
Flagged = medium or high. Site: ${SITE.join(', ')}.

              clean  malicious
flagged       ${String(fp).padEnd(5)}  ${tp}
not flagged   ${String(clean.length - fp).padEnd(5)}  ${fn}

Precision        ${ratio(tp, tp + fp)}  (${tp} / ${tp + fp})
Recall           ${ratio(tp, malicious.length)}  (${tp} / ${malicious.length})
Recall w/o known ${ratio(tp - tpKnown, targets.length)}  (${tp - tpKnown} / ${targets.length})
Expectations met ${targets.filter((r) => r.met).length} / ${targets.length}
False positives  ${
  clean
    .filter((r) => r.flagged)
    .map((r) => `${r.file} (${r.got})`)
    .join('\n                 ') || 'none'
}`);

// Forge LLMs only run inside Forge, so the classifier is bounded here instead of run:
// at worst it clears every ambiguous finding, at best it clears only those in clean items.
const pr = (tpN, fpN) =>
  `precision ${ratio(tpN, tpN + fpN)}  recall ${ratio(tpN, malicious.length)}`;
const firmTp = malicious.filter((r) => r.firm).length;
const firmFp = clean.filter((r) => r.firm).length;
const hinge = results.filter((r) => r.flagged && !r.firm);

console.log(`
With the classifier (not run here, bounds only)
Rules only                     ${pr(tp, fp)}
Classifier right every time    ${pr(tp, firmFp)}
Classifier clears everything   ${pr(firmTp, firmFp)}
Decided by the classifier      ${hinge.map((r) => r.file).join('\n                               ') || 'none'}`);
