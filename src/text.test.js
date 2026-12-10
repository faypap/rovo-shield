import { expect, test } from 'vitest';
import { clip } from './text.js';

const c = String.fromCodePoint;

test.each([
  ['zero width', `a${c(0x200b)}b`, 'ab'],
  ['tags', `a${c(0xe0049, 0xe0047)}b`, 'ab'],
  ['bidi', `a${c(0x202e)}b`, 'ab'],
  ['variation selectors', `a${c(0xfe01, 0xe0110)}b`, 'ab'],
  ['hangul filler', `a${c(0x3164)}b`, 'ab'],
  ['control characters and spaces', ` a\u0000\n\t b `, 'a b'],
  ['greek and emoji stay', `Γειά ${c(0x1f389)}`, `Γειά ${c(0x1f389)}`],
  ['undefined', undefined, ''],
])('%s', (_, text, expected) => {
  expect(clip(text)).toBe(expected);
});

test('at most 200 characters, without splitting an emoji', () => {
  expect([...clip(c(0x1f389).repeat(300))]).toHaveLength(200);
});
