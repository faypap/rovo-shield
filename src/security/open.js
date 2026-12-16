import { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { nameOf as pageSource } from '../byline/view.js';
import { claimDaily, withLock } from '../claim.js';
import { read as readConfluence } from '../confluence.js';
import { asApp, read } from '../jira.js';
import { nameOf as issueSource } from '../panel/view.js';
import { readItem } from '../store/store.js';
import { addComment, createIssue } from './issue.js';
import { riskComment, riskIssue } from './risk.js';
import { getTarget } from './target.js';

const DAILY_LIMIT = 20;
// Hashes kept per item, so a page edited for years does not grow a record without end.
const MAX_HASHES = 200;

// A deleted security issue counts as closed.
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

// Another event of the same item may hold the lock for a moment. Waiting keeps its high
// content from being dropped when the holder read the item before that content was saved.
const TRIES = 5;
const WAIT_MS = 1000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// One security issue per item at a time. High content no issue was told about goes into a
// comment on the open one, or into a new issue once the last is closed. Comments cost no
// daily slot, so editing an item over and over cannot use up the limit. Returns
// { created }, { commented } or { skipped } with the reason, which the caller logs.
export async function openSecurityIssue(
  ref,
  changed,
  { wait = () => sleep(WAIT_MS) } = {},
) {
  const high = (await readItem(ref, changed)).sources.filter(
    ({ review, counts }) => !review && counts.high,
  );
  if (!high.length) return { skipped: 'no high' };

  const target = await getTarget();
  if (!target) return { skipped: 'no project in the settings' };

  const subject = await SUBJECTS[ref.product](ref, target);
  if (!subject) return { skipped: 'item is in the security project' };

  const id = `${ref.product}:${ref.item}`;
  for (let i = 0; i < TRIES; i++) {
    if (i) await wait();
    const result = await withLock(`security-lock:${id}`, async () => {
      const last = await kvs.get(`security:${id}`);
      const reported = last?.hashes ?? [];
      const fresh = high.filter(({ hash }) => !reported.includes(hash));
      if (!fresh.length) {
        return { skipped: 'already reported', issue: last.key };
      }
      const hashes = [
        ...new Set([...reported, ...fresh.map(({ hash }) => hash)]),
      ].slice(-MAX_HASHES);

      // If Jira cannot say, a second issue is better than new findings nobody sees.
      let checkFailed;
      const open = last
        ? await isOpen(last.id).catch((e) => {
            checkFailed = e.message;
            return false;
          })
        : false;
      if (open) {
        await addComment(last.id, riskComment(await subject(), fresh));
        await kvs.set(`security:${id}`, { ...last, hashes });
        return { commented: last.key };
      }

      // A failed creation uses up a slot too, so a broken project is not retried all day.
      if (!(await claimDaily('security-issues', DAILY_LIMIT))) {
        throw new Error('daily limit of security issues');
      }
      const created = await createIssue(
        target,
        riskIssue(await subject(), high),
      );
      await kvs.set(`security:${id}`, { ...created, hashes });
      return checkFailed
        ? { created, openCheckFailed: checkFailed, last: last.key }
        : { created };
    });
    if (result) return result;
  }
  return { skipped: 'another event held the lock' };
}
