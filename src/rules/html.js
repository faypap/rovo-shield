import { decodeHTML, decodeHTMLAttribute } from 'entities';
import { findInvisible } from './invisible.js';
import { findLinkIssues } from './links.js';
import { decodePercent } from './percent.js';

const HREF = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const ANCHOR = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;

const hrefIn = (attrs) => {
  const [, double, single] = new RegExp(HREF.source, 'i').exec(attrs) ?? [];
  return decodeHTMLAttribute(double ?? single ?? '');
};

export function htmlLinks(html) {
  if (!html) return [];
  return [...html.matchAll(ANCHOR)].map(([, attrs, inner]) => ({
    text: decodeHTML(inner.replace(/<[^>]*>/g, '')),
    href: hrefIn(attrs),
  }));
}

export function findInvisibleInHtml(html) {
  if (!html) return [];
  // Hrefs are scanned on their own, so blank them here to avoid reporting twice.
  const text = decodeHTML(html.replace(HREF, 'href=""'));
  const findings = findInvisible(text).map((f) => ({ source: 'text', ...f }));

  for (const [, double, single] of html.matchAll(HREF)) {
    const href = decodePercent(decodeHTMLAttribute(double ?? single));
    for (const f of findInvisible(href, { strict: true })) {
      findings.push({ source: 'href', href, ...f });
    }
  }
  return findings;
}

export function findLinksInHtml(html, options) {
  if (!html) return [];
  return findLinkIssues(
    { links: htmlLinks(html), text: decodeHTML(html) },
    options,
  );
}
