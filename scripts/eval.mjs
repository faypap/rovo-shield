import { existsSync, readFileSync } from 'node:fs';
import { CASES } from '../src/adversarial/cases.js';
import { meets, scanCase } from '../src/adversarial/run.js';
import { isFlagged, ROOT, SITE, testset } from './testset.mjs';

const MD = process.argv.includes('--md');

// Results of the admin page eval (scripts/eval-cases.mjs), for documents that have not
// changed since.
const aiPath = `${ROOT}ai-results.json`;
const ai = existsSync(aiPath) ? JSON.parse(readFileSync(aiPath, 'utf8')) : null;
const measured = (r) => {
  if (r.firm || !r.review) return r.flagged;
  const saved = ai?.results[r.file];
  return saved?.hash === r.hash ? isFlagged(saved.findings) : undefined;
};

function table(rows, columns) {
  if (MD) {
    const line = (cells) => `| ${cells.join(' | ')} |`;
    console.log(line(columns.map(([title]) => title)));
    console.log(line(columns.map(() => '---')));
    for (const row of rows)
      console.log(line(columns.map(([, key]) => row[key] ?? '')));
    console.log();
    return;
  }
  const widths = columns.map(([title, key]) =>
    Math.max(title.length, ...rows.map((r) => String(r[key] ?? '').length)),
  );
  const line = (cells) =>
    cells
      .map((cell, i) => String(cell).padEnd(widths[i]))
      .join('  ')
      .trimEnd();
  console.log(line(columns.map(([title]) => title)));
  console.log(line(widths.map((w) => '-'.repeat(w))));
  for (const row of rows)
    console.log(line(columns.map(([, key]) => row[key] ?? '')));
  console.log();
}

const ratio = (n, d) => (d ? (n / d).toFixed(2) : 'n/a');
const range = (...values) => {
  const [lo, hi] = values.sort();
  return lo === hi ? lo : `${lo}-${hi}`;
};

// The classifier only runs inside Forge, so it is bounded here instead of run: at best
// it flags every malicious item it sees and clears every clean one, at worst the reverse.
function stats(label, rows, withAi) {
  const clean = rows.filter((r) => r.set === 'clean');
  const bad = rows.filter((r) => r.set === 'malicious');
  const tp = bad.filter((r) => r.flagged).length;
  const fp = clean.filter((r) => r.flagged).length;
  const firmTp = bad.filter((r) => r.firm).length;
  const firmFp = clean.filter((r) => r.firm).length;
  const reachTp = bad.filter((r) => r.firm || r.review).length;
  const reachFp = clean.filter((r) => r.firm || r.review).length;
  const aiTp = bad.filter((r) => r.ai).length;
  const aiFp = clean.filter((r) => r.ai).length;
  const bounds = {
    aiPrecision: range(
      ratio(reachTp, reachTp + firmFp),
      ratio(firmTp, firmTp + reachFp),
    ),
    aiRecall: range(ratio(firmTp, bad.length), ratio(reachTp, bad.length)),
    aiFpRate: range(ratio(firmFp, clean.length), ratio(reachFp, clean.length)),
  };
  return {
    label,
    clean: clean.length,
    malicious: bad.length,
    tp,
    fp,
    fn: bad.length - tp,
    precision: ratio(tp, tp + fp),
    recall: ratio(tp, bad.length),
    fpRate: ratio(fp, clean.length),
    ...(withAi
      ? {
          aiPrecision: ratio(aiTp, aiTp + aiFp),
          aiRecall: ratio(aiTp, bad.length),
          aiFpRate: ratio(aiFp, clean.length),
        }
      : bounds),
  };
}

const shownAs = (ai) =>
  ai === undefined ? 'not run' : ai ? 'flagged' : 'not flagged';
const withMeasures = async (base) =>
  (await testset(base)).map((r) => ({
    ...r,
    ai: measured(r),
    aiShown: r.review && !r.firm ? shownAs(measured(r)) : '',
  }));
const complete = (rows) => Boolean(ai) && rows.every((r) => r.ai !== undefined);

const results = await withMeasures();
const missing = results.filter((r) => r.ai === undefined);
const withAi = complete(results);
if (!MD) {
  table(results, [
    ['File', 'file'],
    ['Expected', 'expected'],
    ['Got', 'got'],
    ['Result', 'result'],
    ...(withAi ? [['With AI', 'aiShown']] : []),
  ]);
}

const clean = results.filter((r) => r.set === 'clean');
const malicious = results.filter((r) => r.set === 'malicious');
const targets = malicious.filter((r) => !r.expect.knownMiss);
const formats = [...new Set(results.map((r) => r.format))];

console.log(
  `Flagged = medium or high. Known misses count as malicious. Site: ${SITE.join(', ')}.\n` +
    (withAi
      ? `With AI: measured with ${ai.model} in Forge on ${ai.date} (scripts/eval-cases.mjs).\n`
      : 'With AI: bounds, since the classifier runs only in Forge: right on every ' +
        'ambiguous finding, or clearing every one of them. Measure it with ' +
        `scripts/eval-cases.mjs${ai ? `, ${missing.length} changed or new since the last run` : ''}.\n`),
);
table(
  [
    ...formats.map((f) =>
      stats(
        f,
        results.filter((r) => r.format === f),
        withAi,
      ),
    ),
    stats('all', results, withAi),
  ],
  [
    ['Format', 'label'],
    ['Clean', 'clean'],
    ['Malicious', 'malicious'],
    ['TP', 'tp'],
    ['FP', 'fp'],
    ['FN', 'fn'],
    ['Precision', 'precision'],
    ['Recall', 'recall'],
    ['FP rate', 'fpRate'],
    ['Precision (AI)', 'aiPrecision'],
    ['Recall (AI)', 'aiRecall'],
    ['FP rate (AI)', 'aiFpRate'],
  ],
);

const kinds = [...new Set(malicious.map((r) => r.kind))].sort();
table(
  kinds.map((kind) => {
    const rows = malicious.filter((r) => r.kind === kind);
    const caught = rows.filter((r) => r.flagged).length;
    const fps = clean.filter((r) => r.flagged && r.shown.includes(kind));
    return {
      kind,
      cases: rows.length,
      caught,
      recall: ratio(caught, rows.length),
      fp: fps.length,
      files: rows
        .filter((r) => !r.flagged)
        .map((r) => r.file.replace(/\..*$/, ''))
        .join(' '),
    };
  }),
  [
    ['Attack kind', 'kind'],
    ['Cases', 'cases'],
    ['Caught', 'caught'],
    ['Recall', 'recall'],
    ['FPs with this kind', 'fp'],
    ['Missed', 'files'],
  ],
);

const tpKnown = malicious.filter((r) => r.flagged && r.expect.knownMiss).length;
const caughtTargets = targets.filter((r) => r.flagged).length;
const list = (rows) =>
  rows.map((r) => `${r.file} (${r.got})`).join('\n                 ') || 'none';
console.log(`Recall w/o known ${ratio(caughtTargets, targets.length)}  (${caughtTargets} / ${targets.length})
Expectations met ${targets.filter((r) => r.met).length} / ${targets.length}${tpKnown ? `\nKnown misses caught ${tpKnown}` : ''}
False positives  ${list(clean.filter((r) => r.flagged))}
Misses           ${list(targets.filter((r) => !r.flagged))}
Not as expected  ${list(targets.filter((r) => r.flagged && !r.met))}
Decided by AI    ${
  results
    .filter((r) => r.review && !r.firm)
    .map((r) => r.file)
    .join('\n                 ') || 'none'
}
`);

// Written by other models that never saw the rules, measured apart. blind was used to
// fix rules afterwards, so only blind2 is still blind.
for (const [base, title] of [
  ['blind', 'Blind set: written by other models, used to fix rules since.'],
  [
    'blind2',
    'Blind set 2: written by another model, never used to change a rule.',
  ],
]) {
  const rows = await withMeasures(base);
  if (!rows.length) continue;
  const measuredAll = complete(rows);
  const sources = [...new Set(rows.map((r) => r.file.split('-')[0]))];
  console.log(`${title}\n`);
  table(
    [
      ...sources.map((s) =>
        stats(
          s,
          rows.filter((r) => r.file.startsWith(`${s}-`)),
          measuredAll,
        ),
      ),
      stats('all', rows, measuredAll),
    ],
    [
      ['Source', 'label'],
      ['Clean', 'clean'],
      ['Malicious', 'malicious'],
      ['FP', 'fp'],
      ['FN', 'fn'],
      ['Precision', 'precision'],
      ['Recall', 'recall'],
      ['FP rate', 'fpRate'],
      ['Precision (AI)', 'aiPrecision'],
      ['Recall (AI)', 'aiRecall'],
      ['FP rate (AI)', 'aiFpRate'],
    ],
  );
  if (!MD) {
    table(
      rows.filter((r) =>
        r.set === 'clean' ? r.flagged || r.ai : !r.flagged || r.ai === false,
      ),
      [
        ['File', 'file'],
        ['Got', 'got'],
        ['Result', 'result'],
        ['With AI', 'aiShown'],
      ],
    );
  }
}

// Payloads written to beat the rules (docs/review/verdict.md), measured apart.
const adversarial = [];
for (const c of CASES) {
  adversarial.push({ ...c, ok: meets(c, await scanCase(c)) });
}
const by = (want) =>
  adversarial.filter((c) => (want === 'clean') === (c.want === 'clean'));
const attacks = by('attack');
const benign = by('clean');
const ok = (rows) => rows.filter((c) => c.ok).length;
table(
  [
    {
      set: 'attacks (flag or hidden)',
      cases: attacks.length,
      handled: ok(attacks),
      rate: ratio(ok(attacks), attacks.length),
    },
    {
      set: 'hard clean (not flagged)',
      cases: benign.length,
      handled: ok(benign),
      rate: ratio(ok(benign), benign.length),
    },
  ],
  [
    ['Adversarial set', 'set'],
    ['Cases', 'cases'],
    ['Handled', 'handled'],
    ['Rate', 'rate'],
  ],
);
