import api, { route } from '@forge/api';
import { findInvisibleInAdf, findLinksInAdf } from './rules/adf.js';
import { findInvisibleInHtml, findLinksInHtml } from './rules/html.js';
import { findInvisible } from './rules/invisible.js';
import { findLinkIssues, ownSite } from './rules/links.js';

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

const report = (source, id, details) =>
  console.log(JSON.stringify({ source, id, ...details }));

const scanText = (text, internal) => [
  ...findInvisible(text),
  ...findLinkIssues({ text: text ?? '' }, { internal }),
];
const scanHtml = (html, internal) => [
  ...findInvisibleInHtml(html),
  ...findLinksInHtml(html, { internal }),
];
const scanAdf = (doc, internal) => [
  ...findInvisibleInAdf(doc),
  ...findLinksInAdf(doc, { internal }),
];

async function confluence(path) {
  const res = await api.asApp().requestConfluence(path);
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.json();
}

// base is logged until we know whether asApp gives the site or api.atlassian.com here too.
async function scanPage(id) {
  const data = await confluence(
    route`/wiki/api/v2/pages/${id}?body-format=storage`,
  );
  const base = data._links?.base;
  const internal = ownSite(base);
  return {
    base,
    internal,
    findings: scanHtml(data.body?.storage?.value, internal),
  };
}

async function scanComment(id) {
  const data = await confluence(
    route`/wiki/api/v2/footer-comments/${id}?body-format=storage`,
  );
  const base = data._links?.base;
  const internal = ownSite(base);
  return {
    base,
    internal,
    findings: scanHtml(data.body?.storage?.value, internal),
  };
}

async function scanAttachment(id) {
  const meta = await confluence(route`/wiki/api/v2/attachments/${id}`);
  const base = meta._links?.base;
  const internal = ownSite(base);
  if (!meta.mediaType?.startsWith('text/')) {
    return { base, internal, skipped: meta.mediaType };
  }
  if (meta.fileSize > MAX_ATTACHMENT_BYTES) {
    return { base, internal, skipped: 'too large' };
  }

  const res = await api
    .asApp()
    .requestConfluence(
      route`/wiki/rest/api/content/${meta.pageId}/child/attachment/${id}/download`,
    );
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return { base, internal, findings: scanText(await res.text(), internal) };
}

const scanners = {
  page: scanPage,
  comment: scanComment,
  attachment: scanAttachment,
};

export async function onConfluence(event) {
  if (event.selfGenerated) return;
  const { id, type } = event.content ?? event.attachment ?? {};
  const scan = scanners[type];
  if (!scan) return;
  const source = `confluence:${type}`;

  try {
    report(source, id, await scan(id));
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
    report('jira:summary', key, {
      internal,
      findings: scanText(fields?.summary, internal),
    });
    report('jira:description', key, {
      internal,
      findings: scanAdf(fields?.description, internal),
    });
  } catch (e) {
    report('jira:issue', key, { error: e.message });
  }

  if (event.comment) {
    report('jira:comment', event.comment.id, {
      internal,
      findings: scanAdf(event.comment.body, internal),
    });
  }
}
