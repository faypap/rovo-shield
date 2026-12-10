import { beforeEach, describe, expect, test, vi } from 'vitest';

const data = new Map();
// Small pages, so that every multi-source test also covers the cursor.
const PAGE = 2;
const query = () => {
  let start = 0;
  let begins;
  const builder = {
    where: (_, clause) => {
      begins = clause.begins;
      return builder;
    },
    limit: () => builder,
    cursor: (cursor) => {
      start = Number(cursor);
      return builder;
    },
    getMany: async () => {
      const hits = [...data]
        .filter(([key]) => key.startsWith(begins))
        .map(([key, value]) => ({ key, value }));
      const end = start + PAGE;
      return {
        results: hits.slice(start, end),
        nextCursor: end < hits.length ? String(end) : undefined,
      };
    },
  };
  return builder;
};
vi.mock('@forge/kvs', () => ({
  kvs: {
    get: async (key) => data.get(key),
    set: async (key, value) => void data.set(key, structuredClone(value)),
    delete: async (key) => void data.delete(key),
    query,
  },
  WhereConditions: { beginsWith: (begins) => ({ begins }) },
}));
const { markReviewed, readItem, removeSource, saveScan } =
  await import('./store.js');

const finding = (severity, extra) => ({
  where: 'x',
  kind: 'injection',
  severity,
  ...extra,
});
const scan = (source, text, findings = [], version = 1) => ({
  source,
  version,
  segments: [{ text, where: 'x' }],
  findings,
});

beforeEach(() => data.clear());

describe.each([
  ['jira', '10023'],
  ['confluence', '458753'],
])('%s', (product, item) => {
  const ref = { product, item };
  const review = async (source, reviewedBy = 'user-1') => {
    const { sources } = await readItem(ref);
    const { hash } = sources.find((s) => s.source === source);
    return markReviewed(ref, { source, hash, reviewedBy });
  };

  test('a clean comment keeps the findings of the body', async () => {
    await saveScan(ref, scan('body', 'bad', [finding('high')]));
    await saveScan(ref, scan('comment:1', 'ok'));
    await saveScan(ref, scan('comment:2', 'hm', [finding('low')]));
    expect((await readItem(ref)).summary).toEqual({
      severity: 'high',
      counts: { high: 1, medium: 0, low: 1 },
      sources: 3,
      reviewed: false,
    });
  });

  test('a fixed body clears its own findings only', async () => {
    await saveScan(ref, scan('body', 'bad', [finding('high')], 1));
    await saveScan(ref, scan('comment:1', 'bad', [finding('medium')]));
    await saveScan(ref, scan('body', 'good', [], 2));
    expect((await readItem(ref)).summary).toMatchObject({
      severity: 'medium',
      sources: 2,
    });
  });

  test('a slow scan of an older version is dropped', async () => {
    await saveScan(ref, scan('body', 'bad', [finding('high')], 2));
    expect(await saveScan(ref, scan('body', 'good', [], 1))).toBeNull();
    expect((await readItem(ref)).summary.severity).toBe('high');
  });

  test('a review takes only its source out of the summary', async () => {
    await saveScan(ref, scan('body', 'bad', [finding('high')]));
    await saveScan(ref, scan('comment:1', 'bad', [finding('medium')]));
    expect(await review('body')).toMatchObject({ source: 'body' });
    const { summary, sources } = await readItem(ref);
    expect(summary).toMatchObject({ severity: 'medium', reviewed: false });
    expect(sources[0].review).toEqual({
      reviewedBy: 'user-1',
      reviewedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
    });
    expect(sources[1].review).toBeNull();
  });

  test('reviewed only when every flagged source is, low ones do not count', async () => {
    await saveScan(ref, scan('body', 'bad', [finding('high')]));
    await saveScan(ref, scan('comment:1', 'bad', [finding('medium')]));
    await saveScan(ref, scan('comment:2', 'hm', [finding('low')]));
    await review('body');
    expect((await readItem(ref)).summary.reviewed).toBe(false);
    await review('comment:1');
    expect((await readItem(ref)).summary).toMatchObject({
      severity: 'low',
      reviewed: true,
    });
  });

  test('nothing flagged is not reviewed', async () => {
    await saveScan(ref, scan('body', 'ok'));
    expect((await readItem(ref)).summary.reviewed).toBe(false);
  });

  test('a review survives a new scan of the same text', async () => {
    await saveScan(ref, scan('body', 'bad', [finding('high')], 1));
    await review('body');
    await saveScan(ref, scan('body', 'bad', [finding('high')], 2));
    expect((await readItem(ref)).summary).toMatchObject({
      severity: 'none',
      reviewed: true,
    });
  });

  test('a changed text cancels the review', async () => {
    await saveScan(ref, scan('body', 'bad', [finding('high')], 1));
    await review('body');
    await saveScan(ref, scan('body', 'worse', [finding('high')], 2));
    const { summary, sources } = await readItem(ref);
    expect(summary).toMatchObject({ severity: 'high', reviewed: false });
    expect(sources[0].review).toBeNull();
  });

  test('a text that changed while the panel was open is not reviewed', async () => {
    await saveScan(ref, scan('body', 'bad', [finding('high')], 1));
    const { hash } = (await readItem(ref)).sources[0];
    await saveScan(ref, scan('body', 'worse', [finding('high')], 2));
    const request = { source: 'body', hash, reviewedBy: 'user-1' };
    expect(await markReviewed(ref, request)).toBeNull();
    expect((await readItem(ref)).summary.reviewed).toBe(false);
  });

  test('an unknown source cannot be reviewed', async () => {
    const request = {
      source: 'comment:9',
      hash: undefined,
      reviewedBy: 'user-1',
    };
    expect(await markReviewed(ref, request)).toBeNull();
  });

  test('a deleted comment leaves the summary', async () => {
    await saveScan(ref, scan('comment:1', 'bad', [finding('high')]));
    await review('comment:1');
    await removeSource(ref, 'comment:1');
    expect(data.size).toBe(0);
  });
});

test('what was just written wins over a query that does not see it yet', async () => {
  const ref = { product: 'jira', item: '10' };
  await saveScan(ref, scan('comment:1', 'bad', [finding('high')]));
  const body = await saveScan(ref, scan('body', 'bad', [finding('medium')]));
  data.delete('scan:jira:10:body');
  const changed = new Map([
    ['body', body],
    ['comment:1', null],
  ]);
  expect((await readItem(ref, changed)).summary).toMatchObject({
    severity: 'medium',
    sources: 1,
  });
});

test('items do not mix, even when one id starts with the other', async () => {
  const a = { product: 'jira', item: '10' };
  await saveScan(a, scan('body', 'bad', [finding('high')]));
  for (const other of [
    { product: 'jira', item: '1' },
    { product: 'confluence', item: '10' },
  ]) {
    expect((await readItem(other)).summary.sources).toBe(0);
  }
});

test('a missing item id is an error, not a shared key', async () => {
  const ref = { product: 'confluence', item: undefined };
  await expect(saveScan(ref, scan('body', 'x'))).rejects.toThrow('no item');
});
