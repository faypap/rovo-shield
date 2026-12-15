import { beforeEach, describe, expect, test, vi } from 'vitest';

const asUser = vi.fn();
const asApp = vi.fn();
const data = new Map();
vi.mock('@forge/api', () => ({
  default: {
    asUser: () => ({ requestConfluence: asUser }),
    asApp: () => ({ requestConfluence: asApp }),
  },
  route: (parts, ...values) => String.raw({ raw: parts }, ...values),
}));
vi.mock('@forge/kvs', () => {
  const query = (prefix) => ({
    where: (_, begins) => query(begins),
    limit: () => query(prefix),
    getMany: async () => ({
      results: [...data]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => ({ key, value })),
    }),
  });
  return {
    kvs: {
      get: async (key) => data.get(key),
      set: async (key, value) => void data.set(key, value),
      query: () => query(''),
    },
    WhereConditions: { beginsWith: (prefix) => prefix },
  };
});
const report = vi.fn();
vi.mock('../log.js', () => ({ report }));
const { reviewPage } = await import('./review.js');
const { readItem, saveScan } = await import('../store/store.js');

const PAGE = '2523137';
const ref = { product: 'confluence', item: PAGE };
const REVIEWER = 'reviewer';
const json = (body) => ({ ok: true, json: async () => body });
const missing = { ok: false, status: 404 };

let version = 0;
const save = (source, severity = 'high') =>
  saveScan(ref, {
    source,
    version: ++version,
    segments: [{ text: `${source} ${version}`, where: 'x' }],
    findings: severity ? [{ kind: 'injection', severity }] : [],
  });
const seenNow = async () =>
  Object.fromEntries(
    (await readItem(ref)).sources.map(({ source, hash }) => [source, hash]),
  );
const review = async (seen, accountId = REVIEWER) =>
  reviewPage(ref, { accountId, seen: seen ?? (await seenNow()) });
const reviewed = async () => (await readItem(ref)).summary.reviewed;

const operations = (...names) =>
  asUser.mockResolvedValue(
    json({
      operations: names.map((operation) => ({
        operation,
        targetType: 'page',
      })),
    }),
  );

// Serves the page, a footer comment 7 and an attachment att8. Each version is
// { author, collaborators }; `version` changes what one version number returns.
const site = ({
  creator = 'creator',
  page = [{ author: 'writer' }],
  comment = [{ author: 'commenter' }],
  attachment = [{ author: 'uploader' }],
  current,
  version: change = (v) => v,
} = {}) =>
  asApp.mockImplementation(async (path) => {
    const parts = {
      pages: [PAGE, page],
      'footer-comments': ['7', comment],
      attachments: ['att8', attachment],
    };
    const m = path.match(
      /^\/wiki\/api\/v2\/(pages|footer-comments|attachments)\/([^/]+)(?:\/versions\/(\d+))?$/,
    );
    if (!m || m[2] !== parts[m[1]][0]) return missing;
    const versions = parts[m[1]][1];
    if (!m[3]) {
      return json({
        ...(m[1] === 'pages' && { authorId: creator }),
        version: { number: current ?? versions.length },
      });
    }
    const n = Number(m[3]);
    const found = versions[n - 1];
    if (!found) return missing;
    const body = change({
      number: n,
      authorId: found.author,
      collaborators: found.collaborators ?? [],
    });
    return body ? json(body) : missing;
  });

beforeEach(async () => {
  data.clear();
  asApp.mockReset();
  asUser.mockReset();
  report.mockReset();
  operations('read', 'update');
  site();
  await save('body');
});

test('an editor who wrote none of it may review', async () => {
  const before = await seenNow();
  const { refused, reviews } = await review();
  expect(refused).toBeNull();
  expect(reviews.get('body')).toMatchObject({
    reviewedBy: REVIEWER,
    hash: before.body,
  });
  expect(await reviewed()).toBe(true);
});

test('a page with exactly 100 versions can be reviewed', async () => {
  site({ page: Array(100).fill({ author: 'writer' }) });
  expect((await review()).refused).toBeNull();
  expect(asApp).toHaveBeenCalledWith(`/wiki/api/v2/pages/${PAGE}/versions/100`);
});

test('the author of a low or clean comment may review the rest', async () => {
  site({ comment: [{ author: REVIEWER }] });
  await save('comment:7', 'low');
  expect((await review()).refused).toBeNull();
  expect(await reviewed()).toBe(true);
});

describe('refused, with nothing saved', () => {
  const expectRefused = async (reason, result) => {
    expect((await result).refused).toBe(reason);
    expect(await reviewed()).toBe(false);
  };

  test('without permission to edit, asked as the user for this page', async () => {
    operations('read');
    await expectRefused('permission', review());
    expect(asUser).toHaveBeenCalledWith(
      `/wiki/api/v2/pages/${PAGE}/operations`,
    );
  });

  test.each([
    ['the check fails', () => asUser.mockResolvedValue(missing)],
    ['the answer is empty', () => asUser.mockResolvedValue(json({}))],
    [
      'update on something else',
      () =>
        asUser.mockResolvedValue(
          json({ operations: [{ operation: 'update', targetType: 'space' }] }),
        ),
    ],
  ])('permission unknown: %s', async (_, setup) => {
    setup();
    await expectRefused('permission', review());
  });

  test('without an account', async () => {
    await expectRefused('permission', review(undefined, null));
  });

  test('the creator of the page', async () => {
    site({ creator: REVIEWER });
    await expectRefused('author', review());
  });

  test('the author of an earlier version', async () => {
    site({
      page: [{ author: 'writer' }, { author: REVIEWER }, { author: 'other' }],
    });
    await expectRefused('author', review());
  });

  test('a collaborator who did not publish the version', async () => {
    site({
      page: [
        { author: 'writer' },
        { author: 'other', collaborators: [REVIEWER] },
      ],
    });
    await expectRefused('author', review());
  });

  test.each([
    ['comment:7', 'comment', 'the author of a comment'],
    ['attachment:att8', 'attachment', 'the uploader of an attachment'],
  ])('%s: %s', async (source, key) => {
    site({ [key]: [{ author: 'first' }, { author: REVIEWER }] });
    await save(source, 'medium');
    await expectRefused('author', review());
  });

  test('the author of a flagged comment that is not on screen', async () => {
    site({ comment: [{ author: REVIEWER }] });
    await save('comment:7');
    const { body } = await seenNow();
    await expectRefused('author', review({ body }));
  });

  test.each([
    ['more than 100 versions', { page: Array(101).fill({ author: 'w' }) }],
    [
      'a deleted version',
      {
        page: [{ author: 'a' }, { author: 'b' }],
        version: (v) => v.number !== 1 && v,
      },
    ],
    [
      'a version with another number',
      {
        page: [{ author: 'a' }, { author: 'b' }],
        version: (v) => ({ ...v, number: 2 }),
      },
    ],
    ['a current version past the history', { current: 2 }],
    ['no current version', { current: 0 }],
    ['no creator', { creator: null }],
    ['a version without author', { page: [{ author: null }] }],
    [
      'a page version without collaborators',
      { version: (v) => ({ ...v, collaborators: undefined }) },
    ],
    [
      'a collaborator without account',
      { page: [{ author: 'a', collaborators: [''] }] },
    ],
  ])('author unknown: %s', async (_, options) => {
    site(options);
    await expectRefused('unknown author', review());
    expect(report).toHaveBeenCalledWith('confluence:review', PAGE, {
      error: expect.any(String),
    });
  });

  test.each([
    ['request refused', () => asApp.mockResolvedValue(missing)],
    ['request fails', () => asApp.mockRejectedValue(new Error('down'))],
  ])('author unknown: %s', async (_, setup) => {
    setup();
    await expectRefused('unknown author', review());
  });

  test('a source without a known author type', async () => {
    await save('macro:9');
    await expectRefused('unknown author', review());
  });

  test('the content changed after the dialog was opened', async () => {
    const seen = await seenNow();
    await save('body');
    await expectRefused('changed', review(seen));
  });

  test.each([[undefined], [{}], [{ body: 'made up' }], [{ body: null }]])(
    'hashes from the browser: %o',
    async (seen) => {
      await expectRefused(
        'changed',
        reviewPage(ref, { accountId: REVIEWER, seen }),
      );
    },
  );
});

test('a new version of the page brings the findings back', async () => {
  await review();
  expect(await reviewed()).toBe(true);
  await save('body');
  expect(await reviewed()).toBe(false);
  expect((await readItem(ref)).summary.counts.high).toBe(1);
});

test('a source flagged after the dialog was opened stays unreviewed', async () => {
  const seen = await seenNow();
  await save('comment:7');
  expect((await review(seen)).refused).toBeNull();
  const { sources } = await readItem(ref);
  expect(sources.map(({ review }) => Boolean(review))).toEqual([true, false]);
  expect(await reviewed()).toBe(false);
});
