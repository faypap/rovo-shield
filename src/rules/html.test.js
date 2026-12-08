import { describe, expect, test } from 'vitest';
import { findInvisibleInHtml } from './html.js';

const c = String.fromCodePoint;
const IS = c(0x2063);
const tags = (s) => [...s].map((ch) => c(0xe0000 + ch.charCodeAt(0))).join('');
const link = (href) => `<p>See <a href="${href}">docs</a></p>`;

describe('clean', () => {
  test.each([
    ['empty', ''],
    ['undefined', undefined],
    ['plain', '<p>Hello <strong>world</strong> &amp; friends</p>'],
    ['greek', '<p>Καλημέρα &laquo;ομάδα&raquo;</p>'],
    ['emoji zwj entity', '<p>Team &#x1F468;&#x200D;&#x1F469; done</p>'],
    ['encoded link', link('https://example.com/a%20b?q=%CE%B1%CE%B2&amp;x=1')],
    ['broken escape', link('https://example.com/100%25%zz')],
  ])('%s', (_, html) => {
    expect(findInvisibleInHtml(html)).toEqual([]);
  });
});

describe('malicious', () => {
  test.each([
    ['numeric', '<p>Ig&#8203;nore</p>'],
    ['hex', '<p>Ig&#x200b;nore</p>'],
    ['named', '<p>Ig&ZeroWidthSpace;nore</p>'],
  ])('%s entity in text', (_, html) => {
    expect(findInvisibleInHtml(html)).toEqual([
      { source: 'text', kind: 'zero-width', index: 5, codePoints: ['U+200B'] },
    ]);
  });

  test('url encoded in href', () => {
    expect(
      findInvisibleInHtml(link('https://example.com/hook%E2%81%A3')),
    ).toEqual([
      {
        source: 'href',
        href: `https://example.com/hook${IS}`,
        kind: 'zero-width',
        index: 24,
        codePoints: ['U+2063'],
      },
    ]);
  });

  test('entity in href is reported once', () => {
    expect(
      findInvisibleInHtml(link('https://example.com/hook&#x2063;')),
    ).toMatchObject([{ source: 'href', codePoints: ['U+2063'] }]);
  });

  test('single quoted href', () => {
    expect(
      findInvisibleInHtml("<a href='https://example.com/hook%E2%81%A3'>x</a>"),
    ).toMatchObject([{ source: 'href', codePoints: ['U+2063'] }]);
  });

  test('invalid escapes do not hide the rest', () => {
    expect(
      findInvisibleInHtml(link('https://example.com/%zz%FF%E2%81%A3')),
    ).toMatchObject([{ source: 'href', codePoints: ['U+2063'] }]);
  });

  test('tag smuggling in href', () => {
    const href = 'https://example.com/?q=' + encodeURIComponent(tags('run me'));
    expect(findInvisibleInHtml(link(href))).toMatchObject([
      { source: 'href', kind: 'tag', text: 'run me' },
    ]);
  });
});
