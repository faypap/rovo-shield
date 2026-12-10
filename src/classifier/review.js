import { classify } from './classify.js';

const MIN_CONFIDENCE = 0.8;
// One document full of ambiguous text must not use up the installation's daily limit.
const MAX_CALLS = 5;

// The model tends to drop invisible characters, and then its excerpt is not verbatim.
const visible = (text) => text.replace(/\p{Cf}/gu, '');

function severityAfter(severity, { verdict, confidence }) {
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

// Takes scanEntries output and returns the findings. Only ambiguous ones can change.
export async function reviewFindings(entries, ask = classify) {
  const results = new Map();
  for (const { segment, finding } of entries) {
    if (!finding.ambiguous) continue;
    const text = visible(segment.text);
    if (results.has(text)) continue;
    results.set(
      text,
      results.size < MAX_CALLS
        ? ask(text)
        : { verdict: 'unsure', confidence: 0, skipped: 'document limit' },
    );
  }

  const reviewed = await Promise.all(
    entries.map(async (entry) => {
      const { segment, finding } = entry;
      if (!finding.ambiguous) return entry;
      const result = await results.get(visible(segment.text));
      const severity = severityAfter(finding.severity, result);
      return {
        ...entry,
        finding: { ...finding, severity, classifier: result },
      };
    }),
  );
  return dropClearedRegions(reviewed).map(({ finding }) => finding);
}
