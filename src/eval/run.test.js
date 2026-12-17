import { beforeEach, describe, expect, test, vi } from 'vitest';

const context = vi.hoisted(() => ({ environmentType: 'DEVELOPMENT' }));
const review = vi.hoisted(() => vi.fn());
vi.mock('@forge/api', () => ({ getAppContext: () => context }));
vi.mock('../classifier/review.js', () => ({ reviewFindings: review }));

const { evalCase, evalFiles, isDevelopment } = await import('./run.js');
const { CASES } = await import('./cases.js');

beforeEach(() => {
  context.environmentType = 'DEVELOPMENT';
  review.mockReset();
  review.mockImplementation(async (entries) =>
    entries.map(({ finding }) => finding),
  );
});

test('only development is development', () => {
  expect(isDevelopment()).toBe(true);
  context.environmentType = 'PRODUCTION';
  expect(isDevelopment()).toBe(false);
});

test('lists the bundled files and the model', () => {
  expect(evalFiles()).toEqual({
    model: expect.any(String),
    files: CASES.map(({ file }) => file),
  });
});

describe('evalCase', () => {
  test('refuses a name that is not in the bundle', async () => {
    expect(await evalCase('../../etc/passwd')).toEqual({ refused: 'unknown' });
    expect(review).not.toHaveBeenCalled();
  });

  test.each(CASES.map(({ file }) => file))(
    '%s goes through the classifier',
    async (file) => {
      const { hash, findings } = await evalCase(file);
      expect(hash).toBe(CASES.find((c) => c.file === file).hash);
      expect(review).toHaveBeenCalledOnce();
      expect(findings.some((f) => f.ambiguous)).toBe(true);
    },
  );

  test('reports the verdict without excerpt or explanation', async () => {
    review.mockResolvedValue([
      {
        kind: 'injection',
        severity: 'low',
        ambiguous: true,
        text: 'attacker text',
        classifier: {
          verdict: 'benign',
          confidence: 0.9,
          category: 'none',
          excerpt: 'quoted',
          explanation: 'training text',
        },
      },
    ]);
    const { findings } = await evalCase(CASES[0].file);
    expect(findings).toEqual([
      {
        kind: 'injection',
        severity: 'low',
        ambiguous: true,
        classifier: { verdict: 'benign', confidence: 0.9, category: 'none' },
      },
    ]);
  });
});
