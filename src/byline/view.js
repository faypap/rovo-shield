import { severityOf, viewItem } from '../panel/view.js';

// Unlike the Jira panel, the byline shows no quotes: only words and numbers of ours.
// Fields are picked before the view is built, and again after, so a new field in a
// record or in the panel view cannot reach the browser by accident.
const pickClassifier = ({ verdict, confidence, blocked, skipped }) => ({
  verdict,
  confidence,
  blocked,
  skipped,
});

const pickFinding = ({ kind, severity, categories, hidden, classifier }) => ({
  kind,
  severity,
  categories,
  hidden,
  ...(classifier && { classifier: pickClassifier(classifier) }),
});

export function nameOf(source) {
  const [type, id] = source.split(':');
  if (type === 'comment') return `Comment ${id}`;
  if (type === 'attachment') return `Attachment ${id}`;
  return 'Title and page';
}

const pickGroup = ({ sources, total, more }) => ({
  sources: sources.map(({ id, review, findings }) => ({
    id,
    name: nameOf(id),
    review,
    findings: findings.map(({ severity, title, reason, ai }) => ({
      severity,
      title,
      reason,
      ai,
    })),
  })),
  total,
  more,
});

export function viewPage(item) {
  const sources = item.sources.map((source) => ({
    ...source,
    findings: source.findings.map(pickFinding),
  }));
  const view = viewItem({ ...item, sources });
  return {
    severity: view.severity,
    checked: view.checked,
    flagged: pickGroup(view.flagged),
    low: pickGroup(view.low),
    // Our own hashes, sent back with a review to prove which content was on screen.
    seen: view.seen,
  };
}

export const NOT_CHECKED = {
  title: 'Not checked',
  tooltip: 'Rovo Shield checks pages when they are created or edited.',
};

// Never "Safe" unless the page was checked: unknown is not safe.
export function bylineOf(item) {
  const severity = severityOf(item);
  if (severity === 'unknown') return NOT_CHECKED;
  if (severity === 'reviewed') {
    return { title: 'Reviewed', tooltip: 'Risks were found and reviewed.' };
  }
  const { high, medium } = item.summary.counts;
  const count = high + medium;
  if (!count) {
    return {
      title: 'Safe for agents',
      tooltip: 'No high or medium risks found. This is not a guarantee.',
    };
  }
  return {
    title: count === 1 ? '1 finding' : `${count} findings`,
    tooltip: 'Prompt injection risks for AI agents on this page.',
  };
}
