import { decodePercent } from './html.js';
import { findInvisible } from './invisible.js';

export function collectAdf(doc) {
  const parts = [];
  const hrefs = [];

  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'text') {
      parts.push(node.text ?? '');
      for (const mark of node.marks ?? []) {
        if (mark.type === 'link' && mark.attrs?.href)
          hrefs.push(mark.attrs.href);
      }
    } else if (node.type === 'hardBreak') {
      parts.push('\n');
    }
    // Smart links pasted as cards carry the URL in attrs.url instead of a link mark.
    if (node.attrs?.url) hrefs.push(node.attrs.url);
    if (Array.isArray(node.content)) {
      node.content.forEach(walk);
      // Only block nodes have content, so this keeps text from separate blocks apart.
      parts.push('\n');
    }
  }

  walk(doc);
  return { text: parts.join(''), hrefs };
}

export function findInvisibleInAdf(doc) {
  const { text, hrefs } = collectAdf(doc);
  const findings = findInvisible(text).map((f) => ({ source: 'text', ...f }));
  for (const raw of hrefs) {
    const href = decodePercent(raw);
    for (const f of findInvisible(href, { strict: true })) {
      findings.push({ source: 'href', href, ...f });
    }
  }
  return findings;
}
