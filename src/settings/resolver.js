import { isForgePlatformError, route } from '@forge/api';
import Resolver from '@forge/resolver';
import { evalCase, evalFiles, isDevelopment } from '../eval/run.js';
import { asUser, isAdmin, read } from '../jira.js';
import { report } from '../log.js';
import { createIssue, TEST_ISSUE } from '../security/issue.js';
import {
  checkTarget,
  clearTarget,
  getTarget,
  listTypes,
  saveTarget,
} from '../security/target.js';

const resolver = new Resolver();

// The docs do not say that only admins can reach an admin page, so every call checks.
function define(name, handler) {
  resolver.define(name, async ({ payload }) => {
    try {
      if (!(await isAdmin())) return { refused: 'admin' };
      return await handler(payload ?? {});
    } catch (e) {
      // Forge shows its consent screen when these errors reach it.
      if (isForgePlatformError(e)) throw e;
      report('jira:settings', name, { error: e.message });
      return { refused: 'error' };
    }
  });
}

define('getTarget', async () => ({ target: await getTarget() }));

define('findProjects', async ({ query }) => {
  const text = typeof query === 'string' ? query.slice(0, 100) : '';
  const { values } = await read(
    route`/rest/api/3/project/search?query=${text}&orderBy=name&maxResults=50`,
    asUser,
  );
  return { projects: values.map(({ id, key, name }) => ({ id, key, name })) };
});

define('getTypes', ({ projectId }) => listTypes(projectId));

define('save', async (choice) => {
  const result = await checkTarget(choice);
  if (result.target) await saveTarget(result.target);
  return result;
});

define('turnOff', async () => {
  await clearTarget();
  return { target: null };
});

define('sendTest', async (choice) => {
  const { target, ...refusal } = await checkTarget(choice);
  if (!target) return refusal;
  try {
    const { key } = await createIssue(target, TEST_ISSUE);
    return { key };
  } catch (e) {
    report('jira:settings', 'sendTest', { error: e.message });
    // Only admins get here, and they need the reason to fix the project.
    return { refused: 'create', detail: e.message };
  }
});

// The test set eval for scripts/eval-cases.mjs, closed outside development.
define('evalFiles', () =>
  isDevelopment() ? evalFiles() : { model: null, files: [] },
);

define('evalCase', ({ file }) =>
  isDevelopment() ? evalCase(file) : { refused: 'error' },
);

export const onSettings = resolver.getDefinitions();
