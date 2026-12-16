import { route } from '@forge/api';
import { asApp } from '../jira.js';
import { report } from '../log.js';
import { clip } from '../text.js';
import { rememberOwn } from './own.js';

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

export async function addComment(issueId, paragraphs) {
  const res = await asApp(route`/rest/api/3/issue/${issueId}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: doc(paragraphs) }),
  });
  if (!res.ok) throw new Error(`${res.status} ${clip(await res.text())}`);
}
