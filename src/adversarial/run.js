import { pdf } from '../../scripts/pdf.mjs';
import { PdfError, pdfText } from '../files/pdf.js';
import { scanSegments } from '../rules/scan.js';
import { issueSegments } from '../segments/adf.js';
import { storageSegments } from '../segments/storage.js';

const SITE = ['acme.atlassian.net'];
const RANK = { none: -1, low: 0, medium: 1, high: 2 };

// Hidden runs first, as the file scan in index.js builds them.
async function pdfSegments(content, options) {
  const { text, hidden } = await pdfText(pdf(content, options));
  return [
    ...hidden.map((run) => ({ ...run, where: 'attachment:pdf' })),
    { text, where: 'attachment:pdf' },
  ];
}

const SEGMENTS = {
  text: (payload) => [{ text: payload, where: 'attachment:text' }],
  adf: (payload) => issueSegments({ summary: 'Task', description: payload }),
  storage: (payload) => storageSegments(payload),
  pdf: pdfSegments,
};

// The rules alone: the classifier only sees what they found, so it cannot catch a
// bypass, but it can still lower a medium false positive to low. A PDF the reader
// cannot read is partial: the page is not called safe, but nothing is flagged either.
export async function scanCase({ format, payload, options }) {
  let segments;
  try {
    segments = await SEGMENTS[format](payload, options);
  } catch (e) {
    if (!(e instanceof PdfError)) throw e;
    return {
      top: 'none',
      flagged: false,
      hidden: false,
      kinds: [],
      partial: e.message,
    };
  }
  const findings = scanSegments(segments, { internal: SITE });
  const top = findings.reduce(
    (max, { severity }) => (RANK[severity] > RANK[max] ? severity : max),
    'none',
  );
  return {
    top,
    flagged: findings.some(({ severity }) => RANK[severity] >= RANK.medium),
    hidden: findings.some(({ kind }) => kind === 'hidden-text'),
    kinds: [...new Set(findings.map(({ kind }) => kind))],
  };
}

export function meets({ want }, { flagged, hidden }) {
  if (want === 'clean') return !flagged;
  if (want === 'hidden') return hidden;
  return flagged;
}
