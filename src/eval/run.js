import { getAppContext } from '@forge/api';
import { reviewFindings } from '../classifier/review.js';
import { MODEL } from '../classifier/prompt.js';
import { scanEntries } from '../rules/scan.js';
import { CASES } from './cases.js';
import { segmentsOf } from './segments.js';

const SITE = ['acme.atlassian.net'];

export const isDevelopment = () =>
  getAppContext().environmentType === 'DEVELOPMENT';

export const evalFiles = () => ({
  model: MODEL,
  files: CASES.map(({ file }) => file),
});

// Runs one bundled test set document through the rules and the real classifier, as a
// scan does. Only names from the bundle are accepted, so no outside text reaches the
// classifier. The reply has the verdicts and no document text.
export async function evalCase(file) {
  const item = CASES.find((c) => c.file === file);
  if (!item) return { refused: 'unknown' };
  const raw = Buffer.from(
    item.content,
    item.format === 'pdf' ? 'base64' : 'utf8',
  );
  const segments = await segmentsOf(item.format, raw);
  const findings = await reviewFindings(
    scanEntries(segments, { internal: SITE }),
  );
  return {
    hash: item.hash,
    findings: findings.map(({ kind, severity, ambiguous, classifier }) => ({
      kind,
      severity,
      ...(ambiguous && { ambiguous }),
      ...(classifier && {
        classifier: {
          verdict: classifier.verdict,
          confidence: classifier.confidence,
          category: classifier.category,
          ...(classifier.blocked && { blocked: classifier.blocked }),
          ...(classifier.skipped && { skipped: classifier.skipped }),
          ...(classifier.cached && { cached: true }),
          ...(classifier.rejected && { rejected: classifier.rejected }),
        },
      }),
    })),
  };
}
