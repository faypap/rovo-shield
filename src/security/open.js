import { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { claimDaily, withLock } from '../claim.js';
import { asApp, read } from '../jira.js';
import { readItem } from '../store/store.js';
import { createIssue } from './issue.js';
import { riskIssue } from './risk.js';
import { getTarget } from './target.js';

const DAILY_LIMIT = 20;

// A deleted security issue counts as closed. Any other error is thrown, because
// guessing could open a second one.
async function isOpen(id) {
  const res = await asApp(route`/rest/api/3/issue/${id}?fields=status`);
  if (res.status === 404) return false;
  if (!res.ok) throw new Error(`${res.status}`);
  const { fields } = await res.json();
  return fields.status.statusCategory.key !== 'done';
}

// Opens one security issue for a Jira issue with unreviewed high findings. Another one
// follows only when the first is closed and there is high content it was not opened for.
export async function openSecurityIssue(ref, changed) {
  const target = await getTarget();
  if (!target) return null;

  const high = (await readItem(ref, changed)).sources.filter(
    ({ review, counts }) => !review && counts.high,
  );
  if (!high.length) return null;

  const { key, fields } = await read(
    route`/rest/api/3/issue/${ref.item}?fields=project`,
  );
  if (fields.project.id === target.projectId) return null;

  const id = `${ref.product}:${ref.item}`;
  return withLock(`security-lock:${id}`, async () => {
    const last = await kvs.get(`security:${id}`);
    const hashes = high.map(({ hash }) => hash);
    if (last) {
      if (hashes.every((hash) => last.hashes.includes(hash))) return null;
      if (await isOpen(last.id)) return null;
    }
    // A failed creation uses up a slot too, so a broken project is not retried all day.
    if (!(await claimDaily('security-issues', DAILY_LIMIT))) {
      throw new Error('daily limit of security issues');
    }
    const { baseUrl } = await read(route`/rest/api/3/serverInfo`);
    const created = await createIssue(target, riskIssue(key, baseUrl, high));
    await kvs.set(`security:${id}`, { ...created, hashes });
    return created;
  });
}
