import api, { route } from '@forge/api';
import { report } from './log.js';
import { publishStatus } from './status.js';
import { isFlagged } from './store/record.js';
import { markReviewed, readItem } from './store/store.js';

const TEXT_FIELDS = ['summary', 'description'];

// Asked as the user, so Jira applies the project and issue permissions itself.
async function canEdit(issueId) {
  const res = await api
    .asUser()
    .requestJira(
      route`/rest/api/3/mypermissions?issueId=${issueId}&permissions=EDIT_ISSUES`,
    );
  if (!res.ok) return false;
  const { permissions } = await res.json();
  return permissions?.EDIT_ISSUES?.havePermission === true;
}

async function read(path) {
  const res = await api.asApp().requestJira(path);
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

function idOf(user) {
  if (!user?.accountId) throw new Error('no account');
  return user.accountId;
}

const isText = ({ fieldId, field }) => TEXT_FIELDS.includes(fieldId ?? field);

// Everyone who ever changed the summary or description. Throws unless every entry of
// the changelog was read: a missing one could hide an editor.
async function editorsOf(issueId) {
  const editors = [];
  let count = 0;
  for (;;) {
    const page = await read(
      route`/rest/api/3/issue/${issueId}/changelog?startAt=${count}&maxResults=100`,
    );
    if (page.startAt !== count) throw new Error('wrong changelog page');
    for (const { author, items } of page.values) {
      if (items.some(isText)) editors.push(idOf(author));
    }
    count += page.values.length;
    if (page.isLast === true) {
      if (page.total !== count) throw new Error('incomplete changelog');
      return editors;
    }
    if (!page.values.length) throw new Error('incomplete changelog');
  }
}

// Read from Jira at review time. Throws when any of them is unknown.
async function authorsOf(issueId, source) {
  const [type, id] = source.split(':');
  if (type === 'body') {
    const [issue, editors] = await Promise.all([
      read(route`/rest/api/3/issue/${issueId}?fields=reporter,creator`),
      editorsOf(issueId),
    ]);
    const { reporter, creator } = issue.fields;
    // The reporter can be changed, and the changelog does not hold the first text.
    return [idOf(reporter), idOf(creator), ...editors];
  }
  if (type === 'comment') {
    const { author, updateAuthor } = await read(
      route`/rest/api/3/issue/${issueId}/comment/${id}`,
    );
    return [idOf(author), idOf(updateAuthor)];
  }
  throw new Error(`no author for ${type}`);
}

// `seen` maps each source to the hash the reviewer had on screen. A flagged source that
// is missing from it was not shown, so it stays unreviewed.
export async function reviewIssue(ref, { accountId, seen }) {
  if (!accountId || !(await canEdit(ref.item))) {
    return { refused: 'permission' };
  }

  const flagged = (await readItem(ref)).sources.filter(isFlagged);
  const pending = flagged.filter(
    ({ source, review }) => !review && Object.hasOwn(seen ?? {}, source),
  );
  if (!pending.length) return { refused: 'changed' };

  let authors;
  try {
    authors = await Promise.all(
      flagged.map(({ source }) => authorsOf(ref.item, source)),
    );
  } catch (e) {
    report('jira:review', ref.item, { error: e.message });
    return { refused: 'unknown author' };
  }
  if (authors.flat().includes(accountId)) return { refused: 'author' };

  const reviews = new Map();
  for (const { source } of pending) {
    const review = await markReviewed(ref, {
      source,
      hash: seen[source],
      reviewedBy: accountId,
    });
    if (review) reviews.set(source, review);
  }
  let refused = reviews.size < pending.length ? 'changed' : null;
  try {
    if (reviews.size) await publishStatus(ref, undefined, reviews);
  } catch (e) {
    // The review is saved, and the next event of the issue writes the label again.
    report('jira:status', ref.item, { error: e.message });
    refused ??= 'label';
  }
  return { reviews, refused };
}
