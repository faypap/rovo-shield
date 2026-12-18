// Writes the test set documents the classifier decides to src/eval/cases.js, for the
// "Run eval" button of the admin page in the development environment. Paste what the
// button shows into testset/ai-results.json, then npm run eval.
// Run: node scripts/eval-cases.mjs
import { writeFileSync } from 'node:fs';
import { testset } from './testset.mjs';

const items = [];
for (const base of ['', 'blind', 'blind2']) {
  items.push(...(await testset(base)).filter((r) => r.review && !r.firm));
}
const cases = items.map(({ file, format, hash, raw }) => ({
  file,
  format,
  hash,
  content: raw.toString(format === 'pdf' ? 'base64' : 'utf8'),
}));

writeFileSync(
  new URL('../src/eval/cases.js', import.meta.url),
  `// Written by scripts/eval-cases.mjs from testset/. Do not edit.\nexport const CASES = ${JSON.stringify(cases, null, 2)};\n`,
);
console.log(`${cases.length} documents written to src/eval/cases.js`);
