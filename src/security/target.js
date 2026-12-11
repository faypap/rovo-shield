import { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { allowed, asApp, read, readAll } from '../jira.js';

const KEY = 'settings:security';
const SENT = ['project', 'issuetype', 'summary', 'description'];
const ID = /^\d+$/;

// Asked as the app, because the app creates the issues and not the admin.
const canCreate = (projectId) =>
  allowed(
    route`/rest/api/3/mypermissions?projectId=${projectId}&permissions=BROWSE_PROJECTS,CREATE_ISSUES`,
    ['BROWSE_PROJECTS', 'CREATE_ISSUES'],
    asApp,
  );

async function typesOf(projectId) {
  const types = await readAll(
    (startAt) =>
      route`/rest/api/3/issue/createmeta/${projectId}/issuetypes?startAt=${startAt}&maxResults=200`,
    'issueTypes',
  );
  return types
    .filter(({ subtask }) => !subtask)
    .map(({ id, name }) => ({ id, name }));
}

// The issue types the app can create in a project.
export async function listTypes(projectId) {
  if (!ID.test(projectId)) return { refused: 'project' };
  if (!(await canCreate(projectId))) return { refused: 'permission' };
  return { types: await typesOf(projectId) };
}

// Finds out now what would make issue creation fail later, when nobody is watching.
export async function checkTarget({ projectId, typeId } = {}) {
  if (!ID.test(typeId)) return { refused: 'type' };
  const { refused, types } = await listTypes(projectId);
  if (refused) return { refused };
  const type = types.find(({ id }) => id === typeId);
  if (!type) return { refused: 'type' };

  const fields = await readAll(
    (startAt) =>
      route`/rest/api/3/issue/createmeta/${projectId}/issuetypes/${typeId}?startAt=${startAt}&maxResults=200`,
    'fields',
  );
  if (!fields.some(({ fieldId }) => fieldId === 'description')) {
    return { refused: 'description' };
  }
  const missing = fields
    .filter(
      ({ fieldId, required, hasDefaultValue }) =>
        required && !hasDefaultValue && !SENT.includes(fieldId),
    )
    .map(({ name }) => name);
  if (missing.length) return { refused: 'fields', missing };

  const project = await read(route`/rest/api/3/project/${projectId}`);
  return {
    target: {
      projectId,
      projectKey: project.key,
      projectName: project.name,
      typeId,
      typeName: type.name,
    },
  };
}

// Null means off: no security issues are created.
export const getTarget = async () => (await kvs.get(KEY)) ?? null;
export const saveTarget = (target) => kvs.set(KEY, target);
export const clearTarget = () => kvs.delete(KEY);
