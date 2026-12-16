import { route } from '@forge/api';
import { asApp, read } from '../jira.js';
import { report } from '../log.js';
import { clip } from '../text.js';
import { isOwn, rememberOwn } from './own.js';
import { issueSegments } from '../segments/adf.js';

// A paragraph is a string, or { text, href } for a link.
function paragraph(item) {
  const { text, href } = typeof item === 'string' ? { text: item } : item;
  const marks = href && [{ type: 'link', attrs: { href } }];
  return {
    type: 'paragraph',
    content: [{ type: 'text', text, ...(marks && { marks }) }],
  };
}

const doc = (paragraphs) => ({
  type: 'doc',
  version: 1,
  content: paragraphs.map(paragraph),
});

export const TEST_ISSUE = {
  summary: 'Rovo Shield test issue',
  paragraphs: [
    'This issue was created from the Rovo Shield settings page to check that the app can create issues in this project.',
    'Nothing is wrong. You can delete this issue.',
  ],
};

export async function createIssue(
  { projectId, typeId },
  { summary, paragraphs },
) {
  const res = await asApp(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: {
        project: { id: projectId },
        issuetype: { id: typeId },
        summary,
        description: doc(paragraphs),
      },
    }),
  });
  if (!res.ok) throw new Error(`${res.status} ${clip(await res.text())}`);
  const { id, key } = await res.json();
  // The issue exists now: a failure here must not look like a failed creation, which
  // would open a second one.
  try {
    await rememberOwn(id);
  } catch (e) {
    report('jira:own', key, { error: e.message });
  }
  return { id, key };
}

// Adds one paragraph to the description of an issue we created. The own mark moves to
// the new text only if the old one was still ours: text a person added stays checked.
export async function appendLine(id, line) {
  const { fields } = await read(
    route`/rest/api/3/issue/${id}?fields=summary,description`,
  );
  const ours = await isOwn(id, issueSegments(fields));
  const description = {
    ...fields.description,
    content: [...(fields.description?.content ?? []), paragraph(line)],
  };
  const res = await asApp(route`/rest/api/3/issue/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { description } }),
  });
  if (!res.ok) throw new Error(`${res.status} ${clip(await res.text())}`);
  if (ours) await rememberOwn(id);
  return { own: ours };
}
