import api, { route } from '@forge/api';

export const asApp = (...args) => api.asApp().requestJira(...args);
export const asUser = (...args) => api.asUser().requestJira(...args);

export async function read(path, request = asApp) {
  const res = await request(path);
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

// Anything but a clear yes counts as no.
export async function allowed(path, keys, request = asUser) {
  const res = await request(path);
  if (!res.ok) return false;
  const { permissions } = await res.json();
  return keys.every((key) => permissions?.[key]?.havePermission === true);
}

// Reads every page of a list. `pathAt` builds the path for an offset.
export async function readAll(pathAt, key) {
  const items = [];
  for (;;) {
    const page = await read(pathAt(items.length));
    items.push(...page[key]);
    if (items.length >= page.total) return items;
    if (!page[key].length) throw new Error(`incomplete ${key}`);
  }
}

export const isAdmin = () =>
  allowed(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, [
    'ADMINISTER',
  ]);
