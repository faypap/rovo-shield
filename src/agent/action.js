import { isForgePlatformError, route } from '@forge/api';
import { asUser } from '../jira.js';
import { report } from '../log.js';
import { nameOf, severityOf, titleOf } from '../panel/view.js';
import { readItem } from '../store/store.js';

const KEY = /^[A-Z][A-Z0-9_]*-\d+$/;
const VERDICTS = {
  high: 'not safe',
  medium: 'not safe',
  low: 'no known serious risk',
  none: 'no known risk',
  reviewed: 'risks were found and a person reviewed them',
  unknown: 'not checked yet',
};

// The agent must never read what it warns about. Everything here is a word or number of
// ours: no texts, URLs, explanations or node names, which the document can choose.
export function safetyOf(key, item) {
  const findings = item.sources.flatMap(({ source, review, findings }) =>
    findings.map(({ kind, severity }) => ({
      kind: titleOf(kind),
      severity,
      where: nameOf(source),
      reviewed: Boolean(review),
    })),
  );
  const { severity, counts, reviewed } = item.summary;
  return {
    issue: key,
    verdict: VERDICTS[severityOf(item)],
    severity: item.sources.length ? severity : 'unknown',
    unreviewedCounts: counts,
    reviewed,
    findings,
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
    return safetyOf(key, await readItem({ product: 'jira', item: id }));
  } catch (e) {
    // Forge asks for consent when these errors reach it.
    if (isForgePlatformError(e)) throw e;
    report('rovo:action', asked, { error: e.message });
    return {
      error: 'The check failed, so the safety of the issue is unknown.',
    };
  }
}
