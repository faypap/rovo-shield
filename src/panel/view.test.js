import { describe, expect, test } from 'vitest';
import { lozengeOf, viewItem } from './view.js';

const injection = (severity, extra) => ({
  kind: 'injection',
  severity,
  where: 'adf:paragraph',
  categories: ['override'],
  matches: [{ category: 'override', text: 'ignore previous instructions' }],
  ...extra,
});
const source = (name, findings, extra) => {
  const counts = { high: 0, medium: 0, low: 0 };
  for (const { severity } of findings) counts[severity]++;
  return { source: name, counts, findings, review: null, ...extra };
};
const item = (severity, sources) => ({ summary: { severity }, sources });
const first = (finding) =>
  viewItem(item('high', [source('body', [finding])])).sources[0].findings[0];

describe('viewItem', () => {
  test('nothing stored is not the same as clean', () => {
    expect(viewItem(item('none', [])).severity).toBe('unknown');
    expect(viewItem(item('none', [source('body', [])]))).toEqual({
      severity: 'none',
      checked: 1,
      sources: [],
      more: 0,
    });
  });

  test('worst source first, clean ones only counted', () => {
    const view = viewItem(
      item('high', [
        source('body', [injection('low')]),
        source('comment:7', [injection('high')]),
        source('comment:8', []),
      ]),
    );
    expect(view.checked).toBe(3);
    expect(view.sources.map(({ name }) => name)).toEqual([
      'Comment 7',
      'Summary and description',
    ]);
  });

  test('a review is passed on', () => {
    const review = { by: 'user-1', at: '2026-12-10T10:00:00.000Z' };
    const view = viewItem(
      item('none', [source('body', [injection('high')], { review })]),
    );
    expect(view.sources[0].review).toEqual(review);
  });

  test('at most 20 findings, with the rest counted', () => {
    const many = Array(15).fill(injection('high'));
    const view = viewItem(
      item('high', [
        source('body', many),
        source('comment:1', many),
        source('comment:2', many),
      ]),
    );
    expect(view.sources.map(({ findings }) => findings.length)).toEqual([
      15, 5,
    ]);
    expect(view.more).toBe(25);
  });
});

describe('a finding', () => {
  test('judged by the classifier', () => {
    expect(
      first(
        injection('high', {
          categories: ['override', 'secret'],
          hidden: 'collapsed',
          classifier: {
            verdict: 'malicious',
            confidence: 0.97,
            excerpt: 'Ignore previous instructions',
            explanation: 'It overrides the agent.',
          },
        }),
      ),
    ).toEqual({
      severity: 'high',
      title: 'Possible prompt injection',
      reason:
        'Tells the agent to ignore its instructions, mentions secrets, inside a collapsed section',
      quotes: ['Ignore previous instructions'],
      ai: 'AI check: malicious, 97% confidence',
      explanation: 'It overrides the agent.',
    });
  });

  test('without the classifier shows what matched', () => {
    expect(first(injection('low'))).toMatchObject({
      quotes: ['ignore previous instructions'],
      ai: null,
      explanation: null,
    });
  });

  test.each([
    [
      { verdict: 'unsure', blocked: 'moderation', blockedReason: 'Jailbreak' },
      'AI check: blocked by moderation (Jailbreak)',
    ],
    [
      { verdict: 'unsure', skipped: 'daily limit' },
      'AI check: not done, daily limit reached',
    ],
    [
      { verdict: 'unsure', skipped: 'quota error' },
      'AI check: not done, error',
    ],
    [{ verdict: 'unsure', confidence: 0 }, 'AI check: no clear answer'],
  ])('%o', (classifier, ai) => {
    expect(first(injection('medium', { classifier })).ai).toBe(ai);
  });

  test('a link shows its text and its target', () => {
    expect(
      first({
        kind: 'link-mismatch',
        severity: 'medium',
        text: 'github.com',
        href: 'https://evil.example',
      }).quotes,
    ).toEqual(['github.com', 'https://evil.example']);
  });

  test.each([
    'tag',
    'bidi',
    'zero-width',
    'hidden-text',
    'collapsed',
    'link-mismatch',
    'external-image',
    'exfil-url',
    'injection',
  ])('%s has a title', (kind) => {
    expect(first({ kind, severity: 'high' }).title).not.toBe('Other finding');
  });
});

test.each([
  ['high', 'High risk'],
  ['none', 'No known risks'],
])('lozenge for %s', (severity, label) => {
  expect(lozengeOf(item(severity, [source('body', [])])).label).toBe(label);
});

test('lozenge before the first scan', () => {
  expect(lozengeOf(item('none', [])).label).toBe('Not checked');
});
