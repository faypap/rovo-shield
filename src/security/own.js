import { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { read } from '../jira.js';
import { issueSegments } from '../segments/adf.js';
import { hashOf } from '../store/record.js';

const keyOf = (id) => `own:jira:${id}`;

// Labels, properties, the reporter and the text itself can all be set by a user, so
// none of them proves that we wrote an issue. App storage can only be written by the
// app. What is kept is the hash of the summary and description as Jira returns them, so
// the mark holds only while the issue says exactly what we wrote: after any edit the
// issue is checked like every other.
export async function rememberOwn(id) {
  const { fields } = await read(
    route`/rest/api/3/issue/${id}?fields=summary,description`,
  );
  await kvs.set(keyOf(id), hashOf(issueSegments(fields)));
}

export async function isOwn(id, segments) {
  const hash = await kvs.get(keyOf(id));
  return Boolean(hash) && hash === hashOf(segments);
}
