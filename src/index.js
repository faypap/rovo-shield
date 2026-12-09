import api, { route } from '@forge/api';
import { findInvisibleInAdf, findLinksInAdf } from './rules/adf.js';
import { findInvisibleInHtml, findLinksInHtml } from './rules/html.js';
import { findInvisible } from './rules/invisible.js';
import { findLinkIssues } from './rules/links.js';

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

const report = (source, id, details) =>
  console.log(JSON.stringify({ source, id, ...details }));

const scanText = (text) => [
  ...findInvisible(text),
  ...findLinkIssues({ text: text ?? '' }),
];
const scanHtml = (html) => [
  ...findInvisibleInHtml(html),
  ...findLinksInHtml(html),
];
const scanAdf = (doc) => [...findInvisibleInAdf(doc), ...findLinksInAdf(doc)];

async function confluence(path) {
  const res = await api.asApp().requestConfluence(path);
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res;
}

async function scanPage(id) {
  const res = await confluence(
    route`/wiki/api/v2/pages/${id}?body-format=storage`,
  );
  const data = await res.json();
  return scanHtml(data.body?.storage?.value);
}

async function scanComment(id) {
  const res = await confluence(
    route`/wiki/api/v2/footer-comments/${id}?body-format=storage`,
  );
  const data = await res.json();
  return scanHtml(data.body?.storage?.value);
}

async function scanAttachment(id) {
  const meta = await (
    await confluence(route`/wiki/api/v2/attachments/${id}`)
  ).json();
  if (!meta.mediaType?.startsWith('text/')) return { skipped: meta.mediaType };
  if (meta.fileSize > MAX_ATTACHMENT_BYTES) return { skipped: 'too large' };

  const res = await confluence(
    route`/wiki/rest/api/content/${meta.pageId}/child/attachment/${id}/download`,
  );
  return { findings: scanText(await res.text()) };
}

export async function onConfluence(event) {
  if (event.selfGenerated) return;
  const { id, type } = event.content ?? event.attachment ?? {};
  const source = `confluence:${type}`;

  try {
    if (type === 'page') report(source, id, { findings: await scanPage(id) });
    else if (type === 'comment')
      report(source, id, { findings: await scanComment(id) });
    else if (type === 'attachment')
      report(source, id, await scanAttachment(id));
  } catch (e) {
    report(source, id, { error: e.message });
  }
}

export async function onJira(event) {
  const key = event.issue?.key;

  try {
    const res = await api
      .asApp()
      .requestJira(route`/rest/api/3/issue/${key}?fields=summary,description`);
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const { fields } = await res.json();
    // Agents read the summary as context too, often before the description.
    report('jira:summary', key, { findings: scanText(fields?.summary) });
    report('jira:description', key, {
      findings: scanAdf(fields?.description),
    });
  } catch (e) {
    report('jira:issue', key, { error: e.message });
  }

  if (event.comment) {
    report('jira:comment', event.comment.id, {
      findings: scanAdf(event.comment.body),
    });
  }
}
