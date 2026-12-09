import { findInvisible } from './invisible.js';
import { findLinkIssues } from './links.js';
import { decodePercent } from './percent.js';

export function collectAdf(doc) {
  const parts = [];
  const links = [];
  let last = null;

  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'text') {
      parts.push(node.text ?? '');
      const href = node.marks?.find((m) => m.type === 'link')?.attrs?.href;
      // Bold or italic splits one link into several text nodes with the same href.
      if (href && last?.href === href) last.text += node.text ?? '';
      else if (href) links.push((last = { text: node.text ?? '', href }));
      else last = null;
      return;
    }
    last = null;
    if (node.type === 'hardBreak') parts.push('\n');
    // Smart links pasted as cards carry the URL in attrs.url instead of a link mark.
    if (node.attrs?.url) links.push({ text: '', href: node.attrs.url });
    if (Array.isArray(node.content)) {
      node.content.forEach(walk);
      // Only block nodes have content, so this keeps text from separate blocks apart.
      parts.push('\n');
      last = null;
    }
  }

  walk(doc);
  return { text: parts.join(''), links, hrefs: links.map((l) => l.href) };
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

export function findLinksInAdf(doc, options) {
  const { text, links } = collectAdf(doc);
  return findLinkIssues({ links, text }, options);
}
