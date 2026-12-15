import { describe, expect, test } from 'vitest';
import { hashOf, summarize, toRecord } from './record.js';

const now = new Date('2026-12-10T10:00:00Z');
const invisible = String.fromCodePoint(0x200b, 0xe0041);
const dirty = `a${invisible}${'b'.repeat(300)}`;
const clean = `a${'b'.repeat(199)}`;
const record = (findings) =>
  toRecord({ source: 'body', version: 1, segments: [], findings }, now);

test('all stored text is short and has no invisible characters', () => {
  const { findings } = record([
    {
      where: dirty,
      kind: 'injection',
      severity: 'high',
      text: dirty,
      href: dirty,
      style: dirty,
      matches: [{ category: 'override', text: dirty }],
      classifier: {
        verdict: 'malicious',
        confidence: 0.9,
        category: 'override',
        excerpt: dirty,
        explanation: dirty,
        ms: 5,
        usage: {},
        error: { message: dirty },
      },
    },
  ]);
  expect(findings).toEqual([
    {
      where: clean,
      kind: 'injection',
      severity: 'high',
      text: clean,
      href: clean,
      style: clean,
      matches: [{ category: 'override', text: clean }],
      classifier: {
        verdict: 'malicious',
        confidence: 0.9,
        category: 'override',
        excerpt: clean,
        explanation: clean,
      },
    },
  ]);
});

test('keeps the worst findings and counts all of them', () => {
  const low = { kind: 'injection', severity: 'low' };
  const { counts, findings } = record([
    ...Array(30).fill(low),
    { kind: 'tag', severity: 'high' },
  ]);
  expect(counts).toEqual({ high: 1, medium: 0, low: 30 });
  expect(findings).toHaveLength(20);
  expect(findings[0].kind).toBe('tag');
});

test('the largest record fits in a KVS value', () => {
  const long = String.fromCodePoint(0x1f389).repeat(300);
  const finding = {
    where: long,
    kind: 'injection',
    severity: 'high',
    text: long,
    href: long,
    matches: Array(50).fill({ category: 'override', text: long }),
    classifier: { excerpt: long, explanation: long },
  };
  const size = Buffer.byteLength(
    JSON.stringify(record(Array(99).fill(finding))),
  );
  expect(size).toBeLessThan(240 * 1024);
});

test('the hash sees hidden text, styles and links', () => {
  const base = [{ text: 'a', where: 'x' }];
  const variants = [
    [{ text: `a${invisible}`, where: 'x' }],
    [{ text: 'a', where: 'x', style: 'color: #fff' }],
    [{ text: 'a', where: 'x', href: 'https://evil.example' }],
    [{ text: 'a', where: 'x', hidden: 'collapsed' }],
  ];
  expect(hashOf(base)).toBe(hashOf([{ text: 'a', where: 'x' }]));
  expect(new Set([base, ...variants].map(hashOf)).size).toBe(5);
});

describe('partial', () => {
  const now = new Date('2026-12-15T10:00:00Z');
  const of = (partial) =>
    toRecord(
      {
        source: 'attachment:att8',
        version: 1,
        segments: [],
        findings: [],
        partial,
      },
      now,
    );

  test('kept on the record and in the summary', () => {
    expect(of('too large').partial).toBe('too large');
    expect(summarize([of('too large'), of()]).partial).toBe(true);
  });

  test('records and summaries without it stay as they were', () => {
    expect(of()).not.toHaveProperty('partial');
    expect(summarize([of()])).not.toHaveProperty('partial');
  });
});
