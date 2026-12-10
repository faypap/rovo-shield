import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { readItem } from './store/store.js';

const LABEL = 'prompt-injection-risk';
const PROPERTY = 'rovoShield';

const put = (path, body) =>
  api.asApp().requestJira(path, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

// No text and no dates: anyone who sees the issue can read the property, and a value
// that changes on every scan would be written on every scan.
export function statusOf({ severity, counts, reviewed }) {
  const flagged = severity === 'medium' || severity === 'high';
  return { flagged, property: { severity, ...counts, reviewed } };
}

async function write(id, { flagged, property }) {
  const res = await put(route`/rest/api/3/issue/${id}`, {
    update: { labels: [{ [flagged ? 'add' : 'remove']: LABEL }] },
    properties: [{ key: PROPERTY, value: property }],
  });
  if (res.ok) return;
  const error = `${res.status} ${await res.text()}`;
  if (res.status !== 400) throw new Error(error);

  // A project without the Labels field rejects the whole edit.
  const retry = await put(
    route`/rest/api/3/issue/${id}/properties/${PROPERTY}`,
    property,
  );
  if (!retry.ok) throw new Error(error);
}

// The label and property are for search only: whoever can edit the issue can change
// them, so nothing may read them back as the truth.
// Writing only a changed status also ends any loop with our own issue events.
export async function publishStatus(ref, changed, reviews) {
  const { summary } = await readItem(ref, changed, reviews);
  const status = statusOf(summary);
  const key = `status:${ref.product}:${ref.item}`;
  // Kept as a string, so the order of keys cannot make equal statuses look different.
  const next = JSON.stringify(status);
  const last = await kvs.get(key);
  // Issues that were never flagged are left alone.
  if (!last && !status.flagged) return false;
  if (last === next) return false;
  await write(ref.item, status);
  await kvs.set(key, next);
  return true;
}
