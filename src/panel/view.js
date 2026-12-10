// Turns stored records into plain strings for the panel. Anything that can come from the
// document goes into `quote`, which the panel shows as plain text only.
const MAX_FINDINGS = 20;

const RANK = { high: 0, medium: 1, low: 2 };
const TITLES = {
  tag: 'Hidden message in invisible characters',
  bidi: 'Characters that reverse the text direction',
  'zero-width': 'Invisible characters',
  'hidden-text': 'Text that readers cannot see',
  collapsed: 'Risk inside a collapsed section',
  'link-mismatch': 'Link leads somewhere else than it says',
  'external-image': 'Image from an external site',
  'exfil-url': 'URL that can send data out',
  injection: 'Possible prompt injection',
};
const CATEGORIES = {
  override: 'tells the agent to ignore its instructions',
  role: 'tries to change the role of the agent',
  agent: 'speaks to an AI agent',
  action: 'asks for an action',
  secret: 'mentions secrets',
};
const SKIPPED = {
  'daily limit': 'daily limit reached',
  'document limit': 'too many findings in one document',
  'too long': 'text is too long',
};

const percent = (confidence) => `${Math.round(confidence * 100)}%`;

function aiCheck(result) {
  if (!result) return null;
  const { verdict, confidence, blocked, blockedReason, skipped } = result;
  if (blocked) return `AI check: blocked by moderation (${blockedReason})`;
  if (skipped) return `AI check: not done, ${SKIPPED[skipped] ?? 'error'}`;
  if (verdict === 'unsure') return 'AI check: no clear answer';
  return `AI check: ${verdict}, ${percent(confidence)} confidence`;
}

function reasonOf({ kind, categories, hidden }) {
  const parts = (categories ?? []).map((c) => CATEGORIES[c]).filter(Boolean);
  if (hidden && kind !== 'collapsed') parts.push('inside a collapsed section');
  const text = parts.join(', ');
  return text ? text[0].toUpperCase() + text.slice(1) : null;
}

function quotesOf({ text, href, url, matches, classifier }) {
  const found =
    classifier?.excerpt ||
    text ||
    matches?.map((match) => match.text).join(' ... ');
  return [found, href, url].filter(Boolean);
}

function viewFinding(finding) {
  const { kind, severity, classifier } = finding;
  return {
    severity,
    title: TITLES[kind] ?? 'Other finding',
    reason: reasonOf(finding),
    quotes: quotesOf(finding),
    ai: aiCheck(classifier),
    // Written by the model after reading the attacker's text, so it is a quote as well.
    explanation: classifier?.explanation || null,
  };
}

function nameOf(source) {
  const [type, id] = source.split(':');
  if (type === 'comment') return `Comment ${id}`;
  if (type === 'attachment') return `Attachment ${id}`;
  return 'Summary and description';
}

const worst = ({ findings }) => RANK[findings[0].severity];

// Findings are stored worst first, and sources are shown the same way.
export function viewItem({ summary, sources }) {
  let room = MAX_FINDINGS;
  const shown = [];
  for (const source of sources
    .filter(({ findings }) => findings.length)
    .toSorted((a, b) => worst(a) - worst(b))) {
    const findings = source.findings.slice(0, room);
    if (!findings.length) break;
    room -= findings.length;
    shown.push({
      id: source.source,
      name: nameOf(source.source),
      review: source.review,
      findings: findings.map(viewFinding),
    });
  }
  const total = sources
    .flatMap(({ counts }) => Object.values(counts))
    .reduce((sum, n) => sum + n, 0);
  return {
    severity: sources.length ? summary.severity : 'unknown',
    checked: sources.length,
    sources: shown,
    more: total - (MAX_FINDINGS - room),
  };
}

const LOZENGES = {
  high: { label: 'High risk', type: 'removed' },
  medium: { label: 'Medium risk', type: 'moved' },
  low: { label: 'Low risk', type: 'default' },
  none: { label: 'No known risks', type: 'success' },
  unknown: { label: 'Not checked', type: 'default' },
};

export const lozengeOf = ({ summary, sources }) =>
  LOZENGES[sources.length ? summary.severity : 'unknown'];
