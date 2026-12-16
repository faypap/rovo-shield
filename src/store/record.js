import { createHash } from 'node:crypto';
import { clip } from '../text.js';

// Keeps a record well under the 240 KiB limit of a KVS value.
const MAX_FINDINGS = 20;
const MAX_ITEMS = 5;

const RANK = { high: 0, medium: 1, low: 2 };
const CLASSIFIER_FIELDS = [
  'verdict',
  'confidence',
  'category',
  'excerpt',
  'explanation',
  'blocked',
  'blockedReason',
  'skipped',
];

// Segments hold everything the rules see, hidden text and hrefs included, but not
// editor noise such as local ids.
export const hashOf = (segments) =>
  createHash('sha256').update(JSON.stringify(segments)).digest('hex');

// Every string may come from the document, so all of them are clipped, not a list of
// fields that a new rule could forget to extend.
function clipAll(value) {
  if (typeof value === 'string') return clip(value);
  if (Array.isArray(value)) return value.slice(0, MAX_ITEMS).map(clipAll);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, v]) => [key, clipAll(v)]),
    );
  }
  return value;
}

function compact({ classifier, ...finding }) {
  if (!classifier) return clipAll(finding);
  const kept = CLASSIFIER_FIELDS.filter((key) => key in classifier);
  return clipAll({
    ...finding,
    classifier: Object.fromEntries(kept.map((key) => [key, classifier[key]])),
  });
}

function countBySeverity(findings) {
  const counts = { high: 0, medium: 0, low: 0 };
  for (const { severity } of findings) counts[severity]++;
  return counts;
}

// `partial` marks content that was not checked in full, such as a file over the size
// limit. `reader` is the version of the file reader that wrote it.
export function toRecord(
  { source, version, segments, findings, partial, reader },
  now,
) {
  return {
    source,
    version,
    ...(partial && { partial }),
    ...(reader && { reader }),
    hash: hashOf(segments),
    scannedAt: now.toISOString(),
    // Counts cover all findings, also those over the limit.
    counts: countBySeverity(findings),
    findings: findings
      .toSorted((a, b) => RANK[a.severity] - RANK[b.severity])
      .slice(0, MAX_FINDINGS)
      .map(compact),
  };
}

export const isFlagged = ({ counts }) => counts.high + counts.medium > 0;

// Reviewed sources no longer count towards the severity of the item. The item is
// reviewed when every flagged source is.
export function summarize(sources) {
  const counts = { high: 0, medium: 0, low: 0 };
  for (const { review, counts: own } of sources) {
    if (review) continue;
    for (const level of Object.keys(counts)) counts[level] += own[level];
  }
  const flagged = sources.filter(isFlagged);
  const partial = sources.some((source) => source.partial);
  return {
    severity: Object.keys(counts).find((level) => counts[level]) ?? 'none',
    counts,
    sources: sources.length,
    reviewed: flagged.length > 0 && flagged.every(({ review }) => review),
    ...(partial && { partial }),
  };
}
