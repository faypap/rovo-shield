import { beforeEach, describe, expect, test, vi } from 'vitest';

const asUser = vi.fn();
const asApp = vi.fn();
const publishStatus = vi.fn();
const data = new Map();
vi.mock('@forge/api', () => ({
  default: {
    asUser: () => ({ requestJira: asUser }),
    asApp: () => ({ requestJira: asApp }),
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
vi.mock('./status.js', () => ({ publishStatus }));
vi.mock('./log.js', () => ({ report: vi.fn() }));
const { reviewIssue } = await import('./review.js');
const { readItem, saveScan } = await import('./store/store.js');

const ref = { product: 'jira', item: '10023' };
const REVIEWER = 'reviewer';
const json = (body) => ({ ok: true, json: async () => body });
const denied = { ok: false, status: 403 };

let version = 0;
const save = (source, text, severity = 'high') =>
  saveScan(ref, {
    source,
    version: ++version,
    segments: [{ text, where: 'x' }],
    findings: severity ? [{ kind: 'injection', severity }] : [],
  });
const seenNow = async () =>
  Object.fromEntries(
    (await readItem(ref)).sources.map(({ source, hash }) => [source, hash]),
  );
const review = async (seen, accountId = REVIEWER) =>
  reviewIssue(ref, { accountId, seen: seen ?? (await seenNow()) });
const permission = (havePermission) =>
  asUser.mockResolvedValue(
    json({ permissions: { EDIT_ISSUES: { havePermission } } }),
  );
const user = (accountId) => accountId && { accountId };
const change = (accountId, ...fields) => ({
  author: user(accountId),
  items: fields.map((field) => ({ field, fieldId: field })),
});
// Serves the changelog two entries at a time, whatever page size is asked for.
const changelogPage = (entries, startAt) => ({
  startAt,
  total: entries.length,
  isLast: startAt + 2 >= entries.length,
  values: entries.slice(startAt, startAt + 2),
});
const authors = ({
  reporter = 'reporter',
  creator = 'creator',
  comment = 'commenter',
  commentEditor = comment,
  changelog = [],
  page = changelogPage,
} = {}) =>
  asApp.mockImplementation(async (path) => {
    if (path.includes('/comment/')) {
      return json({ author: user(comment), updateAuthor: user(commentEditor) });
    }
    if (path.includes('/changelog')) {
      const startAt = Number(path.match(/startAt=(\d+)/)[1]);
      return page === denied ? denied : json(page(changelog, startAt));
    }
    return json({
      fields: { reporter: user(reporter), creator: user(creator) },
    });
  });
const reviewed = async () => (await readItem(ref)).summary.reviewed;

beforeEach(async () => {
  data.clear();
  publishStatus.mockReset();
  permission(true);
  authors();
  await save('body', 'bad');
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
  expect(publishStatus).toHaveBeenCalledWith(ref, undefined, reviews);
});

describe('refused, with nothing saved', () => {
  const expectRefused = async (reason, result) => {
    expect((await result).refused).toBe(reason);
    expect(await reviewed()).toBe(false);
    expect(publishStatus).not.toHaveBeenCalled();
  };

  test('without Edit issues, asked as the user for this issue', async () => {
    permission(false);
    await expectRefused('permission', review());
    expect(asUser).toHaveBeenCalledWith(
      '/rest/api/3/mypermissions?issueId=10023&permissions=EDIT_ISSUES',
    );
  });

  test.each([
    ['the check fails', () => asUser.mockResolvedValue(denied)],
    ['the answer is empty', () => asUser.mockResolvedValue(json({}))],
  ])('permission unknown: %s', async (_, setup) => {
    setup();
    await expectRefused('permission', review());
  });

  test('without an account', async () => {
    await expectRefused('permission', review(undefined, null));
  });

  test('the reporter of a flagged body', async () => {
    await expectRefused('author', review(undefined, 'reporter'));
  });

  test('the creator, after making someone else the reporter', async () => {
    authors({ changelog: [change('creator', 'reporter')] });
    await expectRefused('author', review(undefined, 'creator'));
  });

  test('the author of one flagged comment, for all sources', async () => {
    await save('comment:7', 'bad', 'medium');
    await expectRefused('author', review(undefined, 'commenter'));
  });

  test('the author of a flagged comment that is not on screen', async () => {
    await save('comment:7', 'bad');
    const { body } = await seenNow();
    await expectRefused('author', review({ body }, 'commenter'));
  });

  test.each([
    ['no reporter', () => authors({ reporter: null })],
    ['no creator', () => authors({ creator: null })],
    ['request refused', () => asApp.mockResolvedValue(denied)],
    ['request fails', () => asApp.mockRejectedValue(new Error('down'))],
  ])('author unknown: %s', async (_, setup) => {
    setup();
    await expectRefused('unknown author', review());
  });

  test.each([['summary'], ['description']])(
    'an editor of the %s who is not the reporter',
    async (field) => {
      authors({ changelog: [change('editor', 'status', field)] });
      await expectRefused('author', review(undefined, 'editor'));
    },
  );

  test('an earlier editor, also when someone else edited later', async () => {
    authors({
      changelog: [
        change('editor', 'description'),
        change('other', 'description'),
      ],
    });
    await expectRefused('author', review(undefined, 'editor'));
  });

  test('an editor on the last page of the changelog', async () => {
    const other = change('other', 'status');
    authors({
      changelog: [other, other, other, other, change('editor', 'description')],
    });
    await expectRefused('author', review(undefined, 'editor'));
  });

  test.each([['commenter'], ['editor']])(
    'a comment written by commenter and edited by editor: %s',
    async (accountId) => {
      authors({ commentEditor: 'editor' });
      await save('comment:7', 'bad');
      await expectRefused('author', review(undefined, accountId));
    },
  );

  const long = Array(5).fill(change('other', 'status'));
  test.each([
    ['cannot be read', { page: denied }],
    [
      'fails on a later page',
      { page: (all, at) => (at ? {} : changelogPage(all, at)) },
    ],
    [
      'ends before its total',
      { page: (all, at) => ({ ...changelogPage(all, at), isLast: true }) },
    ],
    [
      'stops giving entries',
      {
        page: (all, at) => ({
          ...changelogPage(all, at),
          values: at ? [] : all.slice(0, 2),
          isLast: false,
        }),
      },
    ],
    ['repeats the first page', { page: (all) => changelogPage(all, 0) }],
    [
      'starts after the entry asked for',
      {
        page: (all, at) => ({
          ...changelogPage(all, at + 1),
          total: all.length - 1,
        }),
      },
    ],
    [
      'has no total',
      { page: () => ({ startAt: 0, values: [], isLast: true }) },
    ],
    ['has an edit by nobody', { changelog: [change(null, 'description')] }],
  ])('a changelog that %s', async (_, setup) => {
    authors({ changelog: long, ...setup });
    await expectRefused('unknown author', review());
  });

  test('a comment without its last editor', async () => {
    authors({ commentEditor: null });
    await save('comment:7', 'bad');
    await expectRefused('unknown author', review());
  });

  test('a source without a known author type', async () => {
    await save('attachment:9', 'bad');
    await expectRefused('unknown author', review());
  });

  test('the text changed after the panel was opened', async () => {
    const seen = await seenNow();
    await save('body', 'worse');
    await expectRefused('changed', review(seen));
  });

  test.each([[undefined], [{}], [{ body: 'made up' }], [{ body: null }]])(
    'hashes from the browser: %o',
    async (seen) => {
      await expectRefused(
        'changed',
        reviewIssue(ref, { accountId: REVIEWER, seen }),
      );
    },
  );
});

test('the author of a low or clean comment may review the rest', async () => {
  await save('comment:7', 'hm', 'low');
  await save('comment:8', 'ok', null);
  expect((await review(undefined, 'commenter')).refused).toBeNull();
  expect(await reviewed()).toBe(true);
});

test('a source flagged after the panel was opened stays unreviewed', async () => {
  const seen = await seenNow();
  await save('comment:7', 'bad');
  await review(seen);
  const { sources } = await readItem(ref);
  expect(sources.map(({ review }) => Boolean(review))).toEqual([true, false]);
  expect(await reviewed()).toBe(false);
});

test('a later change of the text cancels the review', async () => {
  await review();
  await save('body', 'bad');
  expect(await reviewed()).toBe(true);
  await save('body', 'bad, and worse');
  expect(await reviewed()).toBe(false);
});

test('a review stays when only the label could not be written', async () => {
  publishStatus.mockRejectedValue(new Error('403'));
  expect((await review()).refused).toBe('label');
  expect(await reviewed()).toBe(true);
});

test('changing other fields does not make someone an author', async () => {
  const entry = change(REVIEWER, 'status', 'labels');
  authors({ changelog: [entry, entry, entry] });
  expect((await review()).refused).toBeNull();
});

test('editing the description does not matter when only a comment is flagged', async () => {
  await save('body', 'fine', null);
  await save('comment:7', 'bad');
  authors({ changelog: [change(REVIEWER, 'description')] });
  expect((await review()).refused).toBeNull();
});
