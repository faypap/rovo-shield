import api, { isForgePlatformError, route } from '@forge/api';
import { nameOf as pageSourceName } from '../byline/view.js';
import { asUser } from '../jira.js';
import { report } from '../log.js';
import {
  nameOf as issueSourceName,
  severityOf,
  titleOf,
} from '../panel/view.js';
import { readItem } from '../store/store.js';

const KEY = /^[A-Z][A-Z0-9_]*-\d+$/;
const PAGE_ID = /^\d{1,20}$/;
const PAGE_IN_URL = /(?:\/pages\/|[?&]pageId=)(\d{1,20})(?:[/?#&]|$)/;
const VERDICTS = {
  high: 'not safe',
  medium: 'not safe',
  low: 'no known serious risk',
  none: 'no known risk',
  reviewed: 'risks were found and a person reviewed them',
  unknown: 'not checked yet',
};
const PARTIAL = 'not fully checked, some files could not be read';

// The agent must never read what it warns about. Everything here is a word or number of
// ours: no texts, URLs, explanations, titles or file names, which the document can choose.
function safetyOf(item, nameOf) {
  const findings = item.sources.flatMap(({ source, review, findings }) =>
    findings.map(({ kind, severity }) => ({
      kind: titleOf(kind),
      severity,
      where: nameOf(source),
      reviewed: Boolean(review),
    })),
  );
  const notChecked = item.sources
    .filter(({ partial }) => partial)
    .map(({ source }) => nameOf(source));
  const { severity, counts, reviewed } = item.summary;
  const level = severityOf(item);
  // Unknown is not safe: a file we could not read may hold anything.
  const clean = ['none', 'low', 'reviewed'].includes(level);
  return {
    verdict: clean && notChecked.length ? PARTIAL : VERDICTS[level],
    severity: item.sources.length ? severity : 'unknown',
    unreviewedCounts: counts,
    reviewed,
    findings,
    ...(notChecked.length && { notChecked }),
  };
}

export const issueSafety = (key, item) => ({
  issue: key,
  ...safetyOf(item, issueSourceName),
});

export const pageSafety = (id, item) => ({
  page: id,
  ...safetyOf(item, pageSourceName),
});

function failed(where, asked, e, what) {
  // Forge asks for consent when these errors reach it.
  if (isForgePlatformError(e)) throw e;
  report(where, asked, { error: e.message });
  return {
    error: `The check failed, so the safety of the ${what} is unknown.`,
  };
}

// The key was written by a model, so it is only a question. Reading the issue as the
// user is the permission check, and it covers issue security too.
export async function checkIssueSafety({ issueKey } = {}) {
  const asked = String(issueKey ?? '')
    .trim()
    .toUpperCase();
  if (!KEY.test(asked)) return { error: 'This is not an issue key.' };

  try {
    const res = await asUser(route`/rest/api/3/issue/${asked}?fields=project`);
    if ([401, 403, 404].includes(res.status)) {
      return { error: 'The issue does not exist or you cannot see it.' };
    }
    if (!res.ok) throw new Error(`${res.status}`);
    const { id, key } = await res.json();
    return issueSafety(key, await readItem({ product: 'jira', item: id }));
  } catch (e) {
    return failed('rovo:action', asked, e, 'issue');
  }
}

// Agents often have the link to a page rather than its id.
export function pageIdOf(value) {
  const asked = String(value ?? '').trim();
  if (PAGE_ID.test(asked)) return asked;
  return asked.match(PAGE_IN_URL)?.[1] ?? null;
}

// Same rule as for issues: Confluence decides if this user may see the page.
export async function checkPageSafety({ pageId } = {}) {
  const asked = pageIdOf(pageId);
  if (!asked) return { error: 'This is not a page ID or page link.' };

  try {
    const res = await api
      .asUser()
      .requestConfluence(route`/wiki/api/v2/pages/${asked}`);
    if ([401, 403, 404].includes(res.status)) {
      return { error: 'The page does not exist or you cannot see it.' };
    }
    if (!res.ok) throw new Error(`${res.status}`);
    const { id } = await res.json();
    const page = String(id);
    return pageSafety(
      page,
      await readItem({ product: 'confluence', item: page }),
    );
  } catch (e) {
    return failed('rovo:page', asked, e, 'page');
  }
}
