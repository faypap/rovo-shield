import api, { route } from '@forge/api';
import { reviewFindings } from './classifier/review.js';
import { PdfError, pdfText } from './files/pdf.js';
import { report } from './log.js';
import { ownSite } from './rules/links.js';
import { scanEntries } from './rules/scan.js';
import { openSecurityIssue } from './security/open.js';
import { isOwn } from './security/own.js';
import { adfSegments, issueSegments } from './segments/adf.js';
import { storageSegments } from './segments/storage.js';
import { publishStatus } from './status.js';
import { isFlagged } from './store/record.js';
import { readScan, removeSource, saveScan } from './store/store.js';

export { checkIssueSafety, checkPageSafety } from './agent/action.js';
export { onByline, onBylineStatus } from './byline/resolver.js';
export { onPanel, onPanelStatus } from './panel/resolver.js';
export { onSettings } from './settings/resolver.js';

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
// Text files read in one page scan, so it ends within the time limit of an invocation.
// A PDF can take as long as all of them.
const MAX_PAGE_FILES = 3;
const PDF = 'application/pdf';
const costOf = ({ mediaType }) => (mediaType === PDF ? MAX_PAGE_FILES : 1);
const MAX_LIST_PAGES = 20;
const LATER = 'not read yet';
// Raised when the file reader changes, so every file it read before is read again:
// 1 read PDF text, 2 finds white and tiny text in PDFs, 3 also invisible render modes
// and transparent fills, 4 also text off the page and any text pdf.js leaves out,
// 5 text covered by a shape, and white text on a dark background counts as visible.
// Records from before 1 have none.
const READER = 5;
// Stands for the list of files of a page when it could not be read.
const FILES = 'files';

// A storage error must not hide the findings from the logs.
async function scan(
  ref,
  { source, version, segments, internal, partial, reader, own = false },
  changed,
) {
  const findings = own
    ? []
    : await reviewFindings(scanEntries(segments, { internal }));
  try {
    const record = await saveScan(ref, {
      source,
      version,
      segments,
      findings,
      partial,
      reader,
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
  const version = data.version?.number ?? 0;
  const result = await scan(
    ref,
    { source: 'body', version, segments, internal },
    changed,
  );
  try {
    await scanFiles(ref, version, internal, changed);
  } catch (e) {
    report('confluence:files', id, { error: e.message });
  }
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

// Why a file cannot be read, or null. Any file can hold text for an agent.
function unread({ mediaType = '', fileSize }) {
  if (mediaType.startsWith('text/') || mediaType === PDF) {
    return fileSize <= MAX_ATTACHMENT_BYTES ? null : 'too large';
  }
  if (mediaType.startsWith('image/')) return 'image';
  return 'not supported';
}

// `later` saves the file as partial without reading it, to be read at the next scan.
async function scanFile(meta, internal, changed, later = false) {
  const { id } = meta;
  const partial = unread(meta) ?? (later ? LATER : null);

  const ref = pageRef(meta);
  const source = `attachment:${id}`;
  const version = meta.version?.number ?? 0;
  // Saved without findings, so the page is never called safe while the file is unread.
  if (partial) {
    const result = await scan(
      ref,
      { source, version, segments: [], internal, partial, reader: READER },
      changed,
    );
    return { ref, ...result, partial };
  }

  const file = await readFile(meta);
  if (file.partial) {
    const result = await scan(
      ref,
      {
        source,
        version,
        segments: [],
        internal,
        partial: file.partial,
        reader: READER,
      },
      changed,
    );
    return { ref, ...result, partial: file.partial };
  }
  const result = await scan(
    ref,
    { source, version, segments: file.segments, internal, reader: READER },
    changed,
  );
  return { ref, ...result };
}

// The segments of a file, or why it could not be read.
async function readFile({ id, pageId, mediaType }) {
  const res = await api
    .asApp()
    .requestConfluence(
      route`/wiki/rest/api/content/${pageId}/child/attachment/${id}/download`,
    );
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  if (mediaType !== PDF) {
    return { segments: [{ text: await res.text(), where: 'attachment:text' }] };
  }
  try {
    const { text, hidden } = await pdfText(await res.arrayBuffer());
    // Hidden runs come first: an injection in them is reported once, as hidden.
    return {
      segments: [
        ...hidden.map(({ text, reason }) => ({
          text,
          reason,
          where: 'attachment:pdf',
        })),
        { text, where: 'attachment:pdf' },
      ],
    };
  } catch (e) {
    if (e instanceof PdfError) return { partial: `pdf ${e.message}` };
    throw e;
  }
}

async function scanAttachment(id, changed) {
  const meta = await confluence(route`/wiki/api/v2/attachments/${id}`);
  return scanFile({ ...meta, id }, ownSite(meta._links?.base), changed);
}

async function listFiles(pageId) {
  const files = [];
  let cursor = null;
  for (let i = 0; i < MAX_LIST_PAGES; i++) {
    const page = await confluence(
      cursor
        ? route`/wiki/api/v2/pages/${pageId}/attachments?status=current&limit=250&cursor=${cursor}`
        : route`/wiki/api/v2/pages/${pageId}/attachments?status=current&limit=250`,
    );
    files.push(...page.results);
    const next = page._links?.next;
    if (!next) return files;
    cursor = new URL(next, 'https://confluence').searchParams.get('cursor');
    if (!cursor) throw new Error('no cursor');
  }
  throw new Error('too many files');
}

// Files dropped into the editor send no event we could see, so a page scan reads the
// files of the page too: those without a record of their current version, a few at a
// time. If the list cannot be read, the page is marked partial until it can.
async function scanFiles(ref, version, internal, changed) {
  let files;
  try {
    files = await listFiles(ref.item);
  } catch (e) {
    await scan(
      ref,
      { source: FILES, version, segments: [], internal, partial: 'no list' },
      changed,
    );
    throw e;
  }
  if (await readScan(ref, FILES)) {
    await removeSource(ref, FILES);
    changed.set(FILES, null);
  }

  let spent = 0;
  for (const meta of files) {
    const stored = await readScan(ref, `attachment:${meta.id}`);
    const current = meta.version?.number ?? 0;
    const known = stored && stored.version >= current;
    const stale = stored?.partial === LATER || stored?.reader !== READER;
    if (known && !stale) continue;
    // Files we cannot read are saved as partial at once and cost nothing.
    const cost = unread(meta) ? 0 : costOf(meta);
    const later = spent + cost > MAX_PAGE_FILES;
    // Findings of an older reader stay until the file is read again: "not read yet"
    // would hide them, maybe until the next edit.
    if (later && known && isFlagged(stored)) continue;
    if (!later) spent += cost;
    const { findings, partial } = await scanFile(
      meta,
      internal,
      changed,
      later,
    );
    report('confluence:file', meta.id, {
      findings,
      ...(partial && { partial }),
    });
  }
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
  if (!scanner) {
    // Shows what an event we do not handle carries, without its content.
    report('confluence:event', id ?? null, {
      ignored: event.eventType ?? null,
      type: type ?? null,
      keys: Object.keys(event),
    });
    return;
  }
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
  // Without a page the scan failed, and the error is logged above.
  if (!ref) return;
  await security(ref, 'confluence:security', ref.item, changed);
}

// One line for every security issue created or not created for high content.
async function security(ref, source, id, changed) {
  try {
    const { created, updated, own, skipped, issue, openCheckFailed, last } =
      await openSecurityIssue(ref, changed);
    if (created) {
      report(source, id, {
        created: created.key,
        ...(openCheckFailed && { openCheckFailed, last }),
      });
    } else if (updated) {
      report(source, id, { updated, ...(own === false && { own }) });
    } else if (skipped !== 'no high') {
      report(source, id, { skipped, ...(issue && { issue }) });
    }
  } catch (e) {
    report(source, id, { error: e.message, ...(e.call && { call: e.call }) });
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
    const segments = issueSegments(fields);
    // Our own security issues quote kinds of attacks, which the rules would flag.
    const own = await isOwn(ref.item, segments).catch(() => false);
    const result = await scan(
      ref,
      {
        source: 'body',
        version: timeOf(fields.updated),
        segments,
        internal,
        own,
      },
      changed,
    );
    report('jira:issue', key, { ...result, ...(own && { own }) });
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
  await security(ref, 'jira:security', key, changed);
}
