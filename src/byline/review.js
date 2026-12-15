import api, { route } from '@forge/api';
import { report } from '../log.js';
import { isFlagged } from '../store/record.js';
import { markReviewed, readItem } from '../store/store.js';

// One request per version, so pages with a longer history cannot be reviewed.
const MAX_VERSIONS = 100;
const PARALLEL = 10;

async function read(path) {
  const res = await api.asApp().requestConfluence(path);
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

// Asked as the user, so Confluence applies the space and page permissions itself.
// Anything but a clear yes counts as no.
async function canEdit(pageId) {
  const res = await api
    .asUser()
    .requestConfluence(route`/wiki/api/v2/pages/${pageId}/operations`);
  if (!res.ok) return false;
  const { operations } = await res.json();
  return (operations ?? []).some(
    ({ operation, targetType }) =>
      operation === 'update' && targetType === 'page',
  );
}

const PATHS = {
  body: {
    item: (id) => route`/wiki/api/v2/pages/${id}`,
    version: (id, n) => route`/wiki/api/v2/pages/${id}/versions/${n}`,
  },
  comment: {
    item: (id) => route`/wiki/api/v2/footer-comments/${id}`,
    version: (id, n) => route`/wiki/api/v2/footer-comments/${id}/versions/${n}`,
  },
  attachment: {
    item: (id) => route`/wiki/api/v2/attachments/${id}`,
    version: (id, n) => route`/wiki/api/v2/attachments/${id}/versions/${n}`,
  },
};

function idOf(accountId) {
  if (typeof accountId !== 'string' || !accountId) {
    throw new Error('no account');
  }
  return accountId;
}

// Everyone who published a version, and for the page everyone who edited one with them:
// a version names only the user who published it. Throws unless every version from 1
// to the current one was read, since a missing one could hide an author.
async function authorsOf(pageId, source) {
  const [type, sourceId] = source.split(':');
  const paths = PATHS[type];
  if (!paths) throw new Error(`no author for ${type}`);
  const id = type === 'body' ? pageId : sourceId;

  const item = await read(paths.item(id));
  const count = item.version?.number;
  if (!Number.isInteger(count) || count < 1) throw new Error('no version');
  if (count > MAX_VERSIONS) throw new Error('too many versions');

  const authors = type === 'body' ? [idOf(item.authorId)] : [];
  for (let first = 1; first <= count; first += PARALLEL) {
    const numbers = [];
    for (let n = first; n <= Math.min(first + PARALLEL - 1, count); n++) {
      numbers.push(n);
    }
    const versions = await Promise.all(
      numbers.map((n) => read(paths.version(id, n))),
    );
    versions.forEach(({ number, authorId, collaborators }, i) => {
      if (number !== numbers[i]) throw new Error('wrong version');
      authors.push(idOf(authorId));
      if (type === 'body' && !Array.isArray(collaborators)) {
        throw new Error('no collaborators');
      }
      authors.push(...(collaborators ?? []).map(idOf));
    });
  }
  return authors;
}

// `seen` maps each source to the hash the reviewer had on screen. A flagged source that
// is missing from it was not shown, so it stays unreviewed.
export async function reviewPage(ref, { accountId, seen }) {
  if (!accountId || !(await canEdit(ref.item))) {
    return { refused: 'permission' };
  }

  const flagged = (await readItem(ref)).sources.filter(isFlagged);
  const pending = flagged.filter(
    ({ source, review }) => !review && Object.hasOwn(seen ?? {}, source),
  );
  if (!pending.length) return { refused: 'changed' };

  const authors = [];
  try {
    for (const { source } of flagged) {
      authors.push(...(await authorsOf(ref.item, source)));
    }
  } catch (e) {
    report('confluence:review', ref.item, { error: e.message });
    return { refused: 'unknown author' };
  }
  if (authors.includes(accountId)) return { refused: 'author' };

  const reviews = new Map();
  for (const { source } of pending) {
    const review = await markReviewed(ref, {
      source,
      hash: seen[source],
      reviewedBy: accountId,
    });
    if (review) reviews.set(source, review);
  }
  return {
    reviews,
    refused: reviews.size < pending.length ? 'changed' : null,
  };
}
