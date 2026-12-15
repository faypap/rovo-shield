import api from '@forge/api';

export async function read(path) {
  const res = await api.asApp().requestConfluence(path);
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}
