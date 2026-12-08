import { decodeHTML, decodeHTMLAttribute } from 'entities';
import { findInvisible } from './invisible.js';

const HREF = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const PERCENT_RUN = /(?:%[0-9a-f]{2})+/gi;
const utf8 = new TextDecoder();

// Unlike decodeURIComponent, a stray or invalid escape cannot stop the rest from decoding.
export function decodePercent(s) {
  return s.replace(PERCENT_RUN, (run) =>
    utf8.decode(
      Uint8Array.from(run.slice(1).split('%'), (h) => parseInt(h, 16)),
    ),
  );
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
