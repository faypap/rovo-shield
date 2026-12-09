import { findHiddenText } from './hidden.js';
import { findInvisible } from './invisible.js';
import { findLinkIssues } from './links.js';
import { decodePercent } from './percent.js';

// high: content a human cannot see that carries instructions or sends data out.
// medium: content that misleads the reader or hides a few characters.
// A collapsed region is reported only when something is found inside it, and then
// it is high: the finding is hidden twice.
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

// The same URL often shows up as an href and as visible text; report it once.
const PER_URL = new Set(['external-image', 'exfil-url']);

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

function rulesFor({ text = '', href, style }, internal) {
  // Links and styled runs repeat text that is already in their block's segment.
  if (href) return hrefRules(text, href, internal);
  if (style) {
    const urls = [...style.matchAll(STYLE_URL)].map(([, , url]) => url);
    return [
      ...findHiddenText({ text, style }),
      ...urls.flatMap((url) => hrefRules('', url, internal)),
    ];
  }
  return [...findInvisible(text), ...findLinkIssues({ text }, { internal })];
}

export function scanSegments(segments, { internal = [] } = {}) {
  const findings = [];
  const seen = new Set();
  let region = null;

  for (const segment of segments) {
    const { where, hidden, text } = segment;

    if (hidden !== 'collapsed') region = null;
    else if (!region) region = { where, hidden, text: '', reported: false };
    if (region && !region.text) region.text = preview(text);

    for (const finding of rulesFor(segment, internal)) {
      if (PER_URL.has(finding.kind)) {
        const key = `${finding.kind} ${finding.url}`;
        if (seen.has(key)) continue;
        seen.add(key);
      }
      if (region && !region.reported) {
        region.reported = true;
        findings.push({
          where: region.where,
          hidden: region.hidden,
          severity: SEVERITY.collapsed,
          kind: 'collapsed',
          text: region.text,
        });
      }
      findings.push({
        where,
        ...(hidden && { hidden }),
        severity: SEVERITY[finding.kind],
        ...finding,
      });
    }
  }
  return findings;
}
