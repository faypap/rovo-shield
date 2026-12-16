// Turns stored records into plain strings for the panel. Anything that can come from the
// document goes into `quote`, which the panel shows as plain text only.
const MAX_FINDINGS = 20;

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
  'encoded-injection': 'Encoded instruction (base64)',
};
export const titleOf = (kind) => TITLES[kind] ?? 'Other finding';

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
  if (blocked) {
    const known = blockedReason && blockedReason !== 'unknown';
    return `AI check: blocked by moderation${known ? ` (${blockedReason})` : ''}`;
  }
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
    title: titleOf(kind),
    reason: reasonOf(finding),
    quotes: quotesOf(finding),
    ai: aiCheck(classifier),
    // Written by the model after reading the attacker's text, so it is a quote as well.
    explanation: classifier?.explanation || null,
  };
}

export function nameOf(source) {
  const [type, id] = source.split(':');
  if (type === 'comment') return `Comment ${id}`;
  if (type === 'attachment') return `Attachment ${id}`;
  return 'Summary and description';
}

const order = ({ review, counts }) => (review ? 2 : 0) + (counts.high ? 0 : 1);

// Picks the findings of some levels, grouped by source, up to MAX_FINDINGS.
function group(sources, levels) {
  let room = MAX_FINDINGS;
  const shown = [];
  for (const { source, hash, review, findings } of sources) {
    const picked = findings
      .filter(({ severity }) => levels.includes(severity))
      .slice(0, room);
    if (!picked.length) continue;
    room -= picked.length;
    shown.push({
      id: source,
      hash,
      name: nameOf(source),
      review,
      findings: picked.map(viewFinding),
    });
  }
  const total = sources
    .flatMap(({ counts }) => levels.map((level) => counts[level]))
    .reduce((sum, n) => sum + n, 0);
  return { sources: shown, total, more: total - (MAX_FINDINGS - room) };
}

export function severityOf({ summary, sources }) {
  if (!sources.length) return 'unknown';
  return summary.reviewed ? 'reviewed' : summary.severity;
}

// Unreviewed sources come first, so what waits for a review is always in view.
export function viewItem(item) {
  const sources = item.sources.toSorted((a, b) => order(a) - order(b));
  const flagged = group(sources, ['high', 'medium']);
  return {
    severity: severityOf(item),
    checked: sources.length,
    flagged,
    low: group(sources, ['low']),
    // Sent back with a review, to prove which content was on screen.
    seen: Object.fromEntries(
      flagged.sources
        .filter(({ review }) => !review)
        .map(({ id, hash }) => [id, hash]),
    ),
  };
}

const LOZENGES = {
  high: { label: 'High risk', type: 'removed' },
  medium: { label: 'Medium risk', type: 'moved' },
  low: { label: 'Low risk', type: 'default' },
  none: { label: 'No known risks', type: 'success' },
  reviewed: { label: 'Reviewed', type: 'success' },
  unknown: { label: 'Not checked', type: 'default' },
};

export const lozengeOf = (item) => LOZENGES[severityOf(item)];
