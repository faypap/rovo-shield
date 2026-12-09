import { findInvisible } from './invisible.js';
import { findLinkIssues } from './links.js';
import { decodePercent } from './percent.js';

// The same URL often shows up as an href and as visible text; report it once.
const PER_URL = new Set(['external-image', 'exfil-url']);

export function scanSegments(segments, { internal = [] } = {}) {
  const findings = [];
  const seen = new Set();

  for (const { text = '', href, hidden, where } of segments) {
    const add = (finding) => {
      if (PER_URL.has(finding.kind)) {
        const key = `${finding.kind} ${finding.url}`;
        if (seen.has(key)) return;
        seen.add(key);
      }
      findings.push({ where, ...(hidden && { hidden }), ...finding });
    };

    // A link's text is already part of its block's segment, so only the href is new here.
    if (href) {
      const decoded = decodePercent(href);
      for (const f of findInvisible(decoded, { strict: true })) {
        add({ href: decoded, ...f });
      }
      findLinkIssues({ links: [{ text, href }] }, { internal }).forEach(add);
    } else {
      findInvisible(text).forEach(add);
      findLinkIssues({ text }, { internal }).forEach(add);
    }
  }
  return findings;
}
