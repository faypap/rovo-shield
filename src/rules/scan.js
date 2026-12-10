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
  collapsed: 'high',
  bidi: 'medium',
  'zero-width': 'medium',
  'link-mismatch': 'medium',
  'external-image': 'medium',
};
const PREVIEW = 200;
const STYLE_URL = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;

// The same URL shows up as an href and as visible text, and hidden text is also part
// of its block; report each once. Visible injections repeat per block on purpose.
function keyOf(finding) {
  if (finding.kind === 'external-image' || finding.kind === 'exfil-url') {
    return `${finding.kind} ${finding.url}`;
  }
  if (finding.kind === 'injection') {
    return `injection ${finding.matches
      .map((m) => m.text)
      .sort()
      .join('|')}`;
  }
  return null;
}

// The preview is shown in the panel, so it must not carry the characters we warn about.
function preview(text = '') {
  const clean = text
    .replace(/\p{Cf}/gu, '')
    .replace(/[\p{Cc}\s]+/gu, ' ')
    .trim();
  return [...clean].slice(0, PREVIEW).join('');
}

function hrefRules(text, href, internal) {
  const decoded = decodePercent(href);
  return [
    ...findInvisible(decoded, { strict: true }).map((f) => ({
      href: decoded,
      ...f,
    })),
    ...findLinkIssues({ links: [{ text, href }] }, { internal }),
  ];
}

function rulesFor({ text = '', href, style, hidden }, internal) {
  // Links and styled runs repeat text that is already in their block's segment.
  if (href) return hrefRules(text, href, internal);
  if (style) {
    const urls = [...style.matchAll(STYLE_URL)].map(([, , url]) => url);
    const hiddenText = findHiddenText({ text, style });
    return [
      ...hiddenText,
      ...(hiddenText.length
        ? findInjection(text, { context: 'hidden-text' })
        : []),
      ...urls.flatMap((url) => hrefRules('', url, internal)),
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
  return [
    ...invisible,
    ...findLinkIssues({ text }, { internal }),
    ...findInjection([text, ...tags].join('\n'), { context }),
  ];
}

// Entries keep the segment and collapsed region of each finding for the classifier.
export function scanEntries(segments, { internal = [] } = {}) {
  const entries = [];
  const seen = new Set();
  let region = null;

  for (const segment of segments) {
    const { where, hidden, text } = segment;

    if (hidden !== 'collapsed') region = null;
    else if (!region) region = { where, hidden, text: '', reported: false };
    if (region && !region.text) region.text = preview(text);

    for (const finding of rulesFor(segment, internal)) {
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
