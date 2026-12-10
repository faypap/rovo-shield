import api, { route } from '@forge/api';
import { ownSite } from './rules/links.js';
import { scanSegments } from './rules/scan.js';
import { adfSegments, issueSegments } from './segments/adf.js';
import { storageSegments } from './segments/storage.js';
import { runLlmSpike } from './spike/llm.js';

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

const report = (source, id, details) =>
  console.log(JSON.stringify({ source, id, ...details }));

const scan = (segments, internal) => scanSegments(segments, { internal });

async function confluence(path) {
  const res = await api.asApp().requestConfluence(path);
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.json();
}

async function scanPage(id) {
  const data = await confluence(
    route`/wiki/api/v2/pages/${id}?body-format=storage`,
  );
  const internal = ownSite(data._links?.base);
  const segments = [
    { text: data.title ?? '', where: 'confluence:title' },
    ...storageSegments(data.body?.storage?.value),
  ];
  return { internal, findings: scan(segments, internal) };
}

async function scanComment(id) {
  const data = await confluence(
    route`/wiki/api/v2/footer-comments/${id}?body-format=storage`,
  );
  const internal = ownSite(data._links?.base);
  const segments = storageSegments(data.body?.storage?.value);
  return { internal, findings: scan(segments, internal) };
}

async function scanAttachment(id) {
  const meta = await confluence(route`/wiki/api/v2/attachments/${id}`);
  const internal = ownSite(meta._links?.base);
  if (!meta.mediaType?.startsWith('text/')) {
    return { internal, skipped: meta.mediaType };
  }
  if (meta.fileSize > MAX_ATTACHMENT_BYTES) {
    return { internal, skipped: 'too large' };
  }

  const res = await api
    .asApp()
    .requestConfluence(
      route`/wiki/rest/api/content/${meta.pageId}/child/attachment/${id}/download`,
    );
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const segments = [{ text: await res.text(), where: 'attachment:text' }];
  return { internal, findings: scan(segments, internal) };
}

const scanners = {
  page: scanPage,
  comment: scanComment,
  attachment: scanAttachment,
};

export async function onConfluence(event) {
  if (event.selfGenerated) return;
  const { id, type } = event.content ?? event.attachment ?? {};
  const scanner = scanners[type];
  if (!scanner) return;
  const source = `confluence:${type}`;

  try {
    report(source, id, await scanner(id));
  } catch (e) {
    report(source, id, { error: e.message });
  }
}

// With asApp the issue self points at api.atlassian.com; serverInfo needs no scope.
async function jiraSite() {
  const res = await api.asApp().requestJira(route`/rest/api/3/serverInfo`);
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const { baseUrl } = await res.json();
  const internal = ownSite(baseUrl);
  if (!internal.length) throw new Error(`no site in baseUrl: ${baseUrl}`);
  return internal;
}

export async function onJira(event) {
  const key = event.issue?.key;
  let internal = [];
  try {
    internal = await jiraSite();
  } catch (e) {
    report('jira:site', key, { error: e.message });
  }

  try {
    const res = await api
      .asApp()
      .requestJira(route`/rest/api/3/issue/${key}?fields=summary,description`);
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const { fields } = await res.json();
    // Agents read the summary as context too, often before the description.
    report('jira:issue', key, {
      internal,
      findings: scan(issueSegments(fields), internal),
    });
    if (!event.comment && fields.summary?.startsWith('[llm-spike]')) {
      await runLlmSpike();
    }
  } catch (e) {
    report('jira:issue', key, { error: e.message });
  }

  if (event.comment) {
    report('jira:comment', event.comment.id, {
      internal,
      findings: scan(adfSegments(event.comment.body), internal),
    });
  }
}
