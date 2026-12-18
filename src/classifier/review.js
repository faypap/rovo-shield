import { readVerdict, saveVerdict } from './cache.js';
import { classify } from './classify.js';

const MIN_CONFIDENCE = 0.8;
// One document full of ambiguous text must not use up the installation's daily limit.
const MAX_CALLS = 5;
const MAX_LOOKUPS = 25;
const OVER_LIMIT = {
  verdict: 'unsure',
  confidence: 0,
  skipped: 'document limit',
};

// The model tends to drop invisible characters, and then its excerpt is not verbatim.
const visible = (text) => text.replace(/\p{Cf}/gu, '');

// Moderation blocks the plainest attacks, so the classifier never confirms them. An order
// to drop instructions together with an action or a secret is taken as one, even though
// a text that only quotes such an attack is then high too.
const isBlatant = ({ kind, categories = [] }) =>
  kind === 'injection' &&
  categories.includes('override') &&
  (categories.includes('action') || categories.includes('secret'));

// Moderation blocked 12 attacks and none of the 82 clean texts of the test sets, security
// training included, so a block is enough to lift low to medium.
const atLeastMedium = (severity) => (severity === 'low' ? 'medium' : severity);

function severityAfter(finding, { verdict, confidence, blocked }) {
  const { severity } = finding;
  if (blocked) return isBlatant(finding) ? 'high' : atLeastMedium(severity);
  if (confidence < MIN_CONFIDENCE) return severity;
  if (verdict === 'malicious') return 'high';
  if (verdict === 'benign') return 'low';
  return severity;
}

// A collapsed finding stands for the medium or high findings inside its region, so it
// goes away when the classifier clears all of them.
function dropClearedRegions(entries) {
  const live = new Set(
    entries
      .filter(
        ({ finding }) =>
          finding.kind !== 'collapsed' && finding.severity !== 'low',
      )
      .map(({ region }) => region),
  );
  return entries.filter(
    ({ finding, region }) => finding.kind !== 'collapsed' || live.has(region),
  );
}

async function judge(text, ask) {
  const result = await ask(text);
  await saveVerdict(text, result);
  return result;
}

// Known texts cost nothing, so only new ones count towards MAX_CALLS. A document over
// the limit gets the rest judged the next time it is scanned.
async function judgeAll(texts, ask) {
  const known = await Promise.all(texts.slice(0, MAX_LOOKUPS).map(readVerdict));
  let calls = 0;
  const results = texts.map((text, i) => {
    if (known[i]) return { ...known[i], cached: true };
    if (i >= MAX_LOOKUPS || calls >= MAX_CALLS) return OVER_LIMIT;
    calls++;
    return judge(text, ask);
  });
  return new Map(
    (await Promise.all(results)).map((result, i) => [texts[i], result]),
  );
}

// Takes scanEntries output and returns the findings. Only ambiguous ones can change.
export async function reviewFindings(entries, ask = classify) {
  const ambiguous = entries.filter(({ finding }) => finding.ambiguous);
  const texts = new Set(ambiguous.map(({ segment }) => visible(segment.text)));
  const results = await judgeAll([...texts], ask);

  const reviewed = entries.map((entry) => {
    const { segment, finding } = entry;
    if (!finding.ambiguous) return entry;
    const classifier = results.get(visible(segment.text));
    const severity = severityAfter(finding, classifier);
    return { ...entry, finding: { ...finding, severity, classifier } };
  });
  return dropClearedRegions(reviewed).map(({ finding }) => finding);
}
