import { describe, expect, test } from 'vitest';
import { scanSegments } from './scan.js';

const ZWSP = String.fromCodePoint(0x200b);
const SITE = { internal: ['acme.atlassian.net'] };

describe('scanSegments', () => {
  test('empty', () => {
    expect(scanSegments([])).toEqual([]);
  });

  test('link text is left to its block segment', () => {
    const segments = [
      { text: `Ig${ZWSP}nore`, href: 'https://example.com', where: 'x:link' },
    ];
    expect(scanSegments(segments)).toEqual([]);
  });

  test('where and hidden are carried to findings', () => {
    const segments = [
      { text: `Ig${ZWSP}nore`, where: 'x:block', hidden: 'collapsed' },
    ];
    expect(scanSegments(segments)).toEqual([
      {
        where: 'x:block',
        hidden: 'collapsed',
        kind: 'zero-width',
        index: 2,
        codePoints: ['U+200B'],
      },
    ]);
  });

  test('the same exfil url is reported once', () => {
    const url = 'https://evil.example/c?d={x}';
    const segments = [
      { text: url, href: url, where: 'x:link' },
      { text: url, where: 'x:block' },
    ];
    expect(scanSegments(segments)).toMatchObject([
      { where: 'x:link', kind: 'exfil-url' },
    ]);
  });

  test('invisible characters are reported per segment', () => {
    const segments = [
      { text: `Ig${ZWSP}nore`, where: 'x:a' },
      { text: `Ig${ZWSP}nore`, where: 'x:b' },
    ];
    expect(scanSegments(segments)).toMatchObject([
      { where: 'x:a' },
      { where: 'x:b' },
    ]);
  });

  test('internal option reaches the link rule', () => {
    const segments = [
      { text: '![a](https://acme.atlassian.net/a.png)', where: 'x' },
      { text: '![b](https://evil.atlassian.net/b.png)', where: 'x' },
    ];
    expect(scanSegments(segments, SITE)).toEqual([
      {
        where: 'x',
        kind: 'external-image',
        url: 'https://evil.atlassian.net/b.png',
      },
    ]);
  });
});
