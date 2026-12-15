import api, { route } from '@forge/api';
import { reviewFindings } from './classifier/review.js';
import { report } from './log.js';
import { ownSite } from './rules/links.js';
import { scanEntries } from './rules/scan.js';
import { openSecurityIssue } from './security/open.js';
import { adfSegments, issueSegments } from './segments/adf.js';
import { storageSegments } from './segments/storage.js';
import { publishStatus } from './status.js';
import { removeSource, saveScan } from './store/store.js';

export { checkIssueSafety } from './agent/action.js';
export { onByline, onBylineStatus } from './byline/resolver.js';
export { onPanel, onPanelStatus } from './panel/resolver.js';
export { onSettings } from './settings/resolver.js';

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

// A storage error must not hide the findings from the logs.
async function scan(ref, { source, version, segments, internal }, changed) {
  const findings = await reviewFindings(scanEntries(segments, { internal }));
  try {
    const record = await saveScan(ref, {
      source,
      version,
      segments,
      findings,
    });
    if (record) changed?.set(source, record);
  } catch (e) {
    report(`${ref.product}:store`, ref.item, { error: e.message });
  }
  return { internal, findings };
}

const pageRef = ({ pageId, blogPostId }) => ({
  product: 'confluence',
  item: pageId ?? blogPostId,
});

async function confluence(path) {
  const res = await api.asApp().requestConfluence(path);
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.json();
}

async function scanPage(id, changed) {
  const data = await confluence(
    route`/wiki/api/v2/pages/${id}?body-format=storage`,
  );
  const internal = ownSite(data._links?.base);
  const segments = [
    { text: data.title ?? '', where: 'confluence:title' },
    ...storageSegments(data.body?.storage?.value),
  ];
  const ref = pageRef({ pageId: id });
  const result = await scan(
    ref,
    { source: 'body', version: data.version?.number ?? 0, segments, internal },
    changed,
  );
  return { ref, ...result };
}

async function scanComment(id, changed) {
  const data = await confluence(
    route`/wiki/api/v2/footer-comments/${id}?body-format=storage`,
  );
  const internal = ownSite(data._links?.base);
  const ref = pageRef(data);
  const result = await scan(
    ref,
    {
      source: `comment:${id}`,
      version: data.version?.number ?? 0,
      segments: storageSegments(data.body?.storage?.value),
      internal,
    },
    changed,
  );
  return { ref, ...result };
}

async function scanAttachment(id, changed) {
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
  const ref = pageRef(meta);
  const result = await scan(
    ref,
    {
      source: `attachment:${id}`,
      version: meta.version?.number ?? 0,
      segments: [{ text: await res.text(), where: 'attachment:text' }],
      internal,
    },
    changed,
  );
  return { ref, ...result };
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
  const changed = new Map();

  let ref;
  try {
    const { ref: scanned, ...result } = await scanner(id, changed);
    ref = scanned;
    report(source, id, result);
  } catch (e) {
    report(source, id, { error: e.message });
  }
  // Skipped attachments have no page to report on.
  if (!ref) return;
  try {
    await openSecurityIssue(ref, changed);
  } catch (e) {
    report('confluence:security', ref.item, { error: e.message });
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

const timeOf = (date) => Date.parse(date) || 0;

async function publish(ref, key, changed) {
  try {
    await publishStatus(ref, changed);
  } catch (e) {
    report('jira:status', key, { error: e.message });
  }
}

export async function onJira(event) {
  // The manifest filter drops these already; publishStatus is the last defence.
  if (event.selfGenerated) return;
  const { issue, comment } = event;
  const key = issue?.key;
  const ref = { product: 'jira', item: issue?.id };
  const changed = new Map();

  if (event.eventType === 'avi:jira:deleted:comment') {
    try {
      await removeSource(ref, `comment:${comment.id}`);
      changed.set(`comment:${comment.id}`, null);
    } catch (e) {
      report('jira:store', key, { error: e.message });
    }
    await publish(ref, key, changed);
    return;
  }

  let internal = [];
  try {
    internal = await jiraSite();
  } catch (e) {
    report('jira:site', key, { error: e.message });
  }

  try {
    const res = await api
      .asApp()
      .requestJira(
        route`/rest/api/3/issue/${key}?fields=summary,description,updated`,
      );
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const { fields } = await res.json();
    // Agents read the summary as context too, often before the description.
    const result = await scan(
      ref,
      {
        source: 'body',
        version: timeOf(fields.updated),
        segments: issueSegments(fields),
        internal,
      },
      changed,
    );
    report('jira:issue', key, result);
  } catch (e) {
    report('jira:issue', key, { error: e.message });
  }

  if (comment) {
    const result = await scan(
      ref,
      {
        source: `comment:${comment.id}`,
        version: timeOf(comment.updated),
        segments: adfSegments(comment.body),
        internal,
      },
      changed,
    );
    report('jira:comment', comment.id, result);
  }

  await publish(ref, key, changed);
  try {
    await openSecurityIssue(ref, changed);
  } catch (e) {
    report('jira:security', key, { error: e.message });
  }
}
