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
  return {
    source: name,
    hash: `hash-${name}`,
    counts,
    findings,
    review: null,
    ...extra,
  };
};
const item = (severity, sources) => ({ summary: { severity }, sources });
const first = (finding) => {
  const { flagged, low } = viewItem(item('high', [source('body', [finding])]));
  return [...flagged.sources, ...low.sources][0].findings[0];
};

describe('viewItem', () => {
  test('nothing stored is not the same as clean', () => {
    expect(viewItem(item('none', [])).severity).toBe('unknown');
    expect(viewItem(item('none', [source('body', [])]))).toEqual({
      severity: 'none',
      checked: 1,
      flagged: { sources: [], total: 0, more: 0 },
      low: { sources: [], total: 0, more: 0 },
      seen: {},
    });
  });

  test('low findings are kept apart, also those of a flagged source', () => {
    const view = viewItem(
      item('high', [
        source('body', [injection('low')]),
        source('comment:7', [injection('high'), injection('low')]),
        source('comment:8', []),
      ]),
    );
    expect(view.checked).toBe(3);
    expect(view.flagged).toMatchObject({
      total: 1,
      sources: [{ name: 'Comment 7', findings: [{ severity: 'high' }] }],
    });
    expect(view.low.total).toBe(2);
    expect(view.low.sources.map(({ name }) => name)).toEqual([
      'Comment 7',
      'Summary and description',
    ]);
  });

  const review = {
    reviewedBy: 'user-1',
    reviewedAt: '2026-12-10T10:00:00.000Z',
  };

  test('only unreviewed flagged sources wait for a review', () => {
    const view = viewItem(
      item('high', [
        source('body', [injection('high')], { review }),
        source('comment:1', [injection('medium')]),
        source('comment:2', [injection('low')]),
      ]),
    );
    expect(view.seen).toEqual({ 'comment:1': 'hash-comment:1' });
    expect(view.flagged.sources.map(({ id }) => id)).toEqual([
      'comment:1',
      'body',
    ]);
  });

  test('a reviewed item still lists its findings', () => {
    const view = viewItem({
      summary: { severity: 'none', reviewed: true },
      sources: [source('body', [injection('high')], { review })],
    });
    expect(view).toMatchObject({
      severity: 'reviewed',
      seen: {},
      flagged: { sources: [{ review, findings: [{ severity: 'high' }] }] },
    });
  });

  test('at most 20 findings, and sources left out are not marked as seen', () => {
    const many = Array(15).fill(injection('high'));
    const view = viewItem(
      item('high', [
        source('body', many),
        source('comment:1', many),
        source('comment:2', many),
      ]),
    );
    expect(view.flagged.sources.map(({ findings }) => findings.length)).toEqual(
      [15, 5],
    );
    expect(view.flagged.more).toBe(25);
    expect(Object.keys(view.seen)).toEqual(['body', 'comment:1']);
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
      { verdict: 'unsure', blocked: 'moderation', blockedReason: 'unknown' },
      'AI check: blocked by moderation',
    ],
    [
      { verdict: 'unsure', blocked: 'moderation' },
      'AI check: blocked by moderation',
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

test('lozenge of a reviewed issue', () => {
  const summary = { severity: 'none', reviewed: true };
  const reviewed = { summary, sources: [source('body', [])] };
  expect(lozengeOf(reviewed).label).toBe('Reviewed');
});

test('lozenge before the first scan', () => {
  expect(lozengeOf(item('none', [])).label).toBe('Not checked');
});
