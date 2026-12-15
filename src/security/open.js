import { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { nameOf as pageSource } from '../byline/view.js';
import { claimDaily, withLock } from '../claim.js';
import { read as readConfluence } from '../confluence.js';
import { asApp, read } from '../jira.js';
import { nameOf as issueSource } from '../panel/view.js';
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

// What the security issue is about. Null opens nothing; otherwise a function that is
// called only when an issue is created, so the other requests wait until then.
const SUBJECTS = {
  async jira(ref, target) {
    const { key, fields } = await read(
      route`/rest/api/3/issue/${ref.item}?fields=project`,
    );
    if (fields.project.id === target.projectId) return null;
    return async () => {
      const { baseUrl } = await read(route`/rest/api/3/serverInfo`);
      return {
        label: key,
        href: `${baseUrl}/browse/${key}`,
        place: 'issue',
        view: 'panel',
        nameOf: issueSource,
      };
    };
  },
  async confluence(ref) {
    return async () => {
      const page = await readConfluence(route`/wiki/api/v2/pages/${ref.item}`);
      const base = page._links?.base;
      if (!base) throw new Error('no site');
      // Built from the id: the web link of a page carries its title.
      return {
        label: `Confluence page ${ref.item}`,
        href: `${base}/pages/viewpage.action?pageId=${encodeURIComponent(ref.item)}`,
        place: 'page',
        view: 'byline',
        nameOf: pageSource,
      };
    };
  },
};

// Opens one security issue for an item with unreviewed high findings. Another one follows
// only when the first is closed and there is high content it was not opened for.
export async function openSecurityIssue(ref, changed) {
  const target = await getTarget();
  if (!target) return null;

  const high = (await readItem(ref, changed)).sources.filter(
    ({ review, counts }) => !review && counts.high,
  );
  if (!high.length) return null;

  const subject = await SUBJECTS[ref.product](ref, target);
  if (!subject) return null;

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
    const created = await createIssue(target, riskIssue(await subject(), high));
    await kvs.set(`security:${id}`, { ...created, hashes });
    return created;
  });
}
