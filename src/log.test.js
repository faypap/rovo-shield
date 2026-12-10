import { expect, test } from 'vitest';
import { logFinding } from './log.js';

test('keeps only the safe fields', () => {
  expect(
    logFinding({
      where: 'adf:paragraph',
      hidden: 'collapsed',
      kind: 'injection',
      severity: 'high',
      ambiguous: true,
      context: 'collapsed',
      categories: ['override'],
      matches: [{ category: 'override', text: 'SECRET' }],
      text: 'SECRET',
      href: 'SECRET',
      url: 'SECRET',
      style: 'SECRET',
      classifier: {
        verdict: 'malicious',
        confidence: 0.9,
        excerpt: 'SECRET',
        explanation: 'SECRET',
      },
    }),
  ).toEqual({
    kind: 'injection',
    severity: 'high',
    where: 'adf:paragraph',
    categories: ['override'],
    verdict: 'malicious',
  });
});

test.each([
  ['blocked', { blocked: 'moderation', blockedReason: 'SECRET' }],
  ['skipped', { skipped: 'daily limit' }],
  ['cached', { cached: true }],
])('says when a verdict was %s', (key, extra) => {
  const line = logFinding({
    kind: 'injection',
    severity: 'medium',
    where: 'x',
    classifier: { verdict: 'unsure', ...extra },
  });
  expect(JSON.parse(JSON.stringify(line))).toEqual({
    kind: 'injection',
    severity: 'medium',
    where: 'x',
    verdict: 'unsure',
    [key]: extra[key],
  });
});

test('names taken from the document are reduced to identifiers', () => {
  const where = `storage:evil macro\n"}{:${'x'.repeat(200)}`;
  const { where: logged } = logFinding({
    kind: 'tag',
    severity: 'high',
    where,
  });
  expect(logged).toMatch(/^storage:evil_macro____:x+$/);
  expect(logged).toHaveLength(80);
});
