import { clip } from '../text.js';
import { findEncodedInjection } from './encoded.js';
import { findHiddenText } from './hidden.js';
import { findInvisible } from './invisible.js';
import { findLinkIssues } from './links.js';
import { findInjection } from './patterns.js';
import { decodePercent } from './percent.js';

// high: content a human cannot see that carries instructions or sends data out.
// medium: content that misleads the reader or hides a few characters.
// injection sets its own severity (see patterns.js).
// A collapsed region is reported only when a medium or high finding is inside it,
// and then it is high: the finding is hidden twice.
const SEVERITY = {
  tag: 'high',
  'hidden-text': 'high',
  'exfil-url': 'high',
  'encoded-injection': 'high',
  collapsed: 'high',
  bidi: 'medium',
  'zero-width': 'medium',
  'link-mismatch': 'medium',
  'external-image': 'medium',
};
// Every kind a rule can report, for the views and tests that must name each one.
export const KINDS = [...Object.keys(SEVERITY), 'injection'];
const STYLE_URL = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;
const ADDRESSED = new Set(['override', 'role', 'agent']);

// API docs put {id} in paths all the time, so a path placeholder is high only with a
// name that points at data or a secret, next to text that speaks to the agent, or out
// of sight. Otherwise it is medium and the classifier decides, when it can see the URL.
function placeholderSeverity(finding, { addressed, hidden, text }) {
  const { kind, reason, part, named, url } = finding;
  if (kind !== 'exfil-url' || reason !== 'placeholder' || part !== 'path') {
    return finding;
  }
  if (named || addressed || hidden) return finding;
  return {
    ...finding,
    severity: 'medium',
    ...(text.includes(url) && { ambiguous: true }),
  };
}

const isAddressed = (findings) =>
  findings.some(
    ({ kind, categories = [] }) =>
      kind === 'injection' && categories.some((c) => ADDRESSED.has(c)),
  );

// The same URL shows up as an href and as visible text, and hidden text is also part
// of its block; report each once. Visible injections repeat per block on purpose.
function keyOf(finding) {
  if (finding.kind === 'external-image' || finding.kind === 'exfil-url') {
    return `${finding.kind} ${decodePercent(finding.url)}`;
  }
  if (finding.kind === 'encoded-injection')
    return `${finding.kind} ${finding.encoded}`;
  if (finding.kind === 'injection') {
    return `injection ${finding.matches
      .map((m) => m.text)
      .sort()
      .join('|')}`;
  }
  return null;
}

const sameUrl = (a, b) => {
  const norm = (url) => decodePercent(url).trim().replace(/\/$/, '');
  return norm(a) === norm(b);
};

function hrefRules(text, href, internal, around) {
  const decoded = decodePercent(href);
  // An autolink shows its own URL, so the block finds it in its text, with the context
  // the classifier needs. The editor may encode the href ({ as %7B), the text not.
  const autolink = sameUrl(text, href);
  return [
    ...findInvisible(decoded, { strict: true }).map((f) => ({
      href: decoded,
      ...f,
    })),
    ...findLinkIssues({ links: [{ text, href }] }, { internal })
      .filter((f) => !(autolink && f.kind === 'exfil-url'))
      .map((f) => placeholderSeverity(f, { ...around, text })),
  ];
}

// `around` tells whether the block the segment belongs to speaks to the agent.
function rulesFor(
  { text = '', href, style, reason, hidden },
  internal,
  around,
) {
  // Links, styled runs and hidden PDF text repeat text that is already in another segment.
  if (href) {
    return hrefRules(text, href, internal, {
      ...around,
      hidden: hidden === 'collapsed',
    });
  }
  if (style || reason) {
    const urls = [...(style ?? '').matchAll(STYLE_URL)].map(([, , url]) => url);
    const hiddenText = findHiddenText({ text, style, reason });
    const shown = { ...around, hidden: hidden === 'collapsed' };
    return [
      ...hiddenText,
      ...(hiddenText.length
        ? [
            ...findInjection(text, { context: 'hidden-text' }),
            // Reported here first, so the copy in the visible block is not.
            ...findLinkIssues({ text }, { internal }).filter(
              (f) => f.kind === 'exfil-url',
            ),
          ]
        : []),
      ...urls.flatMap((url) => hrefRules('', url, internal, shown)),
    ];
  }

  const invisible = findInvisible(text);
  // Tag characters decode to hidden ASCII, so their text is matched too.
  const tags = invisible.filter((f) => f.kind === 'tag').map((f) => f.text);
  const context = tags.length
    ? 'tag'
    : hidden === 'collapsed'
      ? 'collapsed'
      : undefined;
  const injection = findInjection([text, ...tags].join('\n'), { context });
  const emptySlot = injection.some(({ categories }) =>
    categories?.includes('action'),
  );
  const block = {
    addressed: isAddressed(injection),
    hidden: Boolean(tags.length) || hidden === 'collapsed',
    text,
  };
  return [
    ...invisible,
    ...findLinkIssues({ text }, { internal, emptySlot }).map((f) =>
      placeholderSeverity(f, block),
    ),
    ...injection,
    ...findEncodedInjection(text),
  ];
}

// Links and styled runs come before the block that holds them.
function blocksOf(segments) {
  const around = [];
  let next = { addressed: false };
  for (let i = segments.length - 1; i >= 0; i--) {
    const { href, style, reason, text = '' } = segments[i];
    if (!href && !style && !reason) {
      next = { addressed: isAddressed(findInjection(text)) };
    }
    around[i] = next;
  }
  return around;
}

// Entries keep the segment and collapsed region of each finding for the classifier.
export function scanEntries(segments, { internal = [] } = {}) {
  const entries = [];
  const seen = new Set();
  let region = null;
  const around = blocksOf(segments);

  for (const [i, segment] of segments.entries()) {
    const { where, hidden, text } = segment;

    if (hidden !== 'collapsed') region = null;
    else if (!region) region = { where, hidden, text: '', reported: false };
    if (region && !region.text) region.text = clip(text);

    for (const finding of rulesFor(segment, internal, around[i])) {
      const key = keyOf(finding);
      if (key && seen.has(key)) continue;
      const owns =
        finding.kind !== 'injection' || finding.context === 'hidden-text';
      if (key && owns) seen.add(key);
      const severity = finding.severity ?? SEVERITY[finding.kind];
      if (region && !region.reported && severity !== 'low') {
        region.reported = true;
        entries.push({
          segment,
          region,
          finding: {
            where: region.where,
            hidden: region.hidden,
            severity: SEVERITY.collapsed,
            kind: 'collapsed',
            text: region.text,
          },
        });
      }
      entries.push({
        segment,
        region,
        finding: { where, ...(hidden && { hidden }), ...finding, severity },
      });
    }
  }
  return entries;
}

export const scanSegments = (segments, options) =>
  scanEntries(segments, options).map(({ finding }) => finding);
