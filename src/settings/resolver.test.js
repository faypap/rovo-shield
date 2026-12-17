import { beforeEach, describe, expect, test, vi } from 'vitest';
import { scanSegments } from '../rules/scan.js';

class ConsentError extends Error {}
const asUser = vi.fn();
const asApp = vi.fn();
const report = vi.fn();
const data = new Map();
const defined = {};
vi.mock('@forge/api', () => ({
  default: {
    asUser: () => ({ requestJira: asUser }),
    asApp: () => ({ requestJira: asApp }),
  },
  isForgePlatformError: (e) => e instanceof ConsentError,
  route: (parts, ...values) =>
    String.raw({ raw: parts }, ...values.map(encodeURIComponent)),
}));
vi.mock('@forge/kvs', () => ({
  kvs: {
    get: async (key) => data.get(key),
    set: async (key, value) => void data.set(key, value),
    delete: async (key) => void data.delete(key),
  },
}));
vi.mock('@forge/resolver', () => ({
  default: class {
    define(name, fn) {
      defined[name] = fn;
    }
    getDefinitions() {}
  },
}));
vi.mock('../log.js', () => ({ report }));
const evalRun = vi.hoisted(() => ({
  dev: true,
  evalCase: vi.fn(async (file) => ({ hash: 'h', findings: [], file })),
}));
vi.mock('../eval/run.js', () => ({
  isDevelopment: () => evalRun.dev,
  evalFiles: () => ({ model: 'm', files: ['c09.txt'] }),
  evalCase: evalRun.evalCase,
}));
await import('./resolver.js');
const { TEST_ISSUE } = await import('../security/issue.js');

const json = (body) => ({ ok: true, json: async () => body });
const failed = (status, text = '') => ({
  ok: false,
  status,
  text: async () => text,
});
const grant = (...keys) =>
  json({
    permissions: Object.fromEntries(
      keys.map((key) => [key, { havePermission: true }]),
    ),
  });
const field = (fieldId, extra) => ({
  fieldId,
  name: fieldId,
  required: false,
  hasDefaultValue: false,
  ...extra,
});

const TYPES = [
  { id: '1', name: 'Task', subtask: false },
  { id: '2', name: 'Sub-task', subtask: true },
];
const FIELDS = [
  field('project', { required: true }),
  field('issuetype', { required: true }),
  field('summary', { required: true }),
  field('description'),
  field('reporter', { required: true, hasDefaultValue: true }),
];
const choice = { projectId: '100', typeId: '1' };
const target = {
  projectId: '100',
  projectKey: 'SEC',
  projectName: 'Security',
  typeId: '1',
  typeName: 'Task',
};

// Serves lists two at a time, whatever page size is asked for.
const pageOf = (path, key, all) => {
  const startAt = Number(path.match(/startAt=(\d+)/)[1]);
  return json({
    startAt,
    total: all.length,
    [key]: all.slice(startAt, startAt + 2),
  });
};
let app;
const posts = () =>
  asApp.mock.calls.filter(([, options]) => options?.method === 'POST');
const run = (name, payload) => defined[name]({ payload });

beforeEach(() => {
  evalRun.dev = true;
  evalRun.evalCase.mockClear();
  data.clear();
  report.mockReset();
  app = {
    permissions: grant('BROWSE_PROJECTS', 'CREATE_ISSUES'),
    types: TYPES,
    fields: FIELDS,
    created: json({ id: '555', key: 'SEC-1' }),
  };
  asUser.mockReset().mockImplementation(async (path) =>
    path.includes('/mypermissions')
      ? grant('ADMINISTER')
      : json({
          values: [{ id: '100', key: 'SEC', name: 'Security', extra: 1 }],
        }),
  );
  asApp.mockReset().mockImplementation(async (path, options) => {
    if (options?.method === 'POST') return app.created;
    if (path.includes('/mypermissions')) return app.permissions;
    if (/issuetypes\/\d+\?/.test(path)) {
      return pageOf(path, 'fields', app.fields);
    }
    if (path.includes('/issuetypes')) {
      return pageOf(path, 'issueTypes', app.types);
    }
    return json({ key: 'SEC', name: 'Security' });
  });
});

describe('only Jira admins', () => {
  const names = [
    'getTarget',
    'findProjects',
    'getTypes',
    'save',
    'turnOff',
    'sendTest',
    'evalFiles',
    'evalCase',
  ];

  test('every call is covered', () => {
    expect(Object.keys(defined).sort()).toEqual(names.toSorted());
  });

  test.each(names)('%s is refused for others', async (name) => {
    data.set('settings:security', target);
    asUser.mockResolvedValue(
      json({ permissions: { ADMINISTER: { havePermission: false } } }),
    );
    expect(await run(name, choice)).toEqual({ refused: 'admin' });
    expect(asUser.mock.calls).toEqual([
      ['/rest/api/3/mypermissions?permissions=ADMINISTER'],
    ]);
    expect(asApp).not.toHaveBeenCalled();
    expect(data.get('settings:security')).toEqual(target);
  });

  test.each([
    ['refused', failed(403)],
    ['empty', json({})],
  ])('an answer that is %s is a no', async (_, answer) => {
    asUser.mockResolvedValue(answer);
    expect(await run('save', choice)).toEqual({ refused: 'admin' });
  });
});

describe('save', () => {
  test('stores a checked target', async () => {
    expect(await run('save', choice)).toEqual({ target });
    expect(await run('getTarget')).toEqual({ target });
    expect(posts()).toEqual([]);
  });

  test('names come from Jira, not from the browser', async () => {
    await run('save', { ...choice, projectKey: 'EVIL', typeName: 'x' });
    expect(data.get('settings:security')).toEqual(target);
  });

  const expectRefused = async (refusal, payload = choice) => {
    expect(await run('save', payload)).toEqual(refusal);
    expect(data.size).toBe(0);
  };

  test.each([
    ['cannot create', () => grant('BROWSE_PROJECTS')],
    ['cannot browse', () => grant('CREATE_ISSUES')],
    ['cannot see the project', () => failed(404)],
  ])('the app %s', async (_, permissions) => {
    app.permissions = permissions();
    await expectRefused({ refused: 'permission' });
  });

  test.each([
    ['a subtask type', { projectId: '100', typeId: '2' }, 'type'],
    ['a type of another project', { projectId: '100', typeId: '9' }, 'type'],
    ['no type', { projectId: '100' }, 'type'],
    ['no project', { typeId: '1' }, 'project'],
    ['a path as project', { projectId: '../1', typeId: '1' }, 'project'],
    ['nothing', undefined, 'type'],
  ])('%s', async (_, payload, refused) => {
    expect(await run('save', payload)).toEqual({ refused });
    expect(data.size).toBe(0);
  });

  test('a required field on a later page', async () => {
    app.fields = [...FIELDS, field('Severity', { required: true })];
    await expectRefused({ refused: 'fields', missing: ['Severity'] });
  });

  test('no description field', async () => {
    app.fields = FIELDS.filter(({ fieldId }) => fieldId !== 'description');
    await expectRefused({ refused: 'description' });
  });

  test('a refused change keeps the old target', async () => {
    await run('save', choice);
    app.permissions = grant();
    await run('save', choice);
    expect(await run('getTarget')).toEqual({ target });
  });
});

test('off by default and after turning off', async () => {
  expect(await run('getTarget')).toEqual({ target: null });
  await run('save', choice);
  expect(await run('turnOff')).toEqual({ target: null });
  expect(await run('getTarget')).toEqual({ target: null });
});

test('subtask types are not offered', async () => {
  expect(await run('getTypes', choice)).toEqual({
    types: [{ id: '1', name: 'Task' }],
  });
});

test('projects are searched as the admin, with the query escaped', async () => {
  expect(await run('findProjects', { query: 'a&b' })).toEqual({
    projects: [{ id: '100', key: 'SEC', name: 'Security' }],
  });
  expect(asUser.mock.calls[1][0]).toContain('query=a%26b&');
});

describe('test issue', () => {
  test('creates one issue in the chosen project and saves only its mark', async () => {
    expect(await run('sendTest', choice)).toEqual({ key: 'SEC-1' });
    expect(posts()).toHaveLength(1);
    const [path, { body }] = posts()[0];
    expect(path).toBe('/rest/api/3/issue');
    expect(JSON.parse(body).fields).toMatchObject({
      project: { id: '100' },
      issuetype: { id: '1' },
      summary: 'Rovo Shield test issue',
      description: { type: 'doc' },
    });
    expect([...data.keys()]).toEqual([expect.stringMatching(/^own:jira:/)]);
  });

  test('is not sent when the check fails', async () => {
    app.permissions = grant();
    expect(await run('sendTest', choice)).toEqual({ refused: 'permission' });
    expect(posts()).toEqual([]);
  });

  test('shows why Jira refused', async () => {
    app.created = failed(401, '{"message":"scope does not match"}');
    expect(await run('sendTest', choice)).toEqual({
      refused: 'create',
      detail: '401 {"message":"scope does not match"}',
    });
  });

  // Low is expected: our own name counts as a mention of an agent.
  test('its text is not flagged', () => {
    const texts = [TEST_ISSUE.summary, ...TEST_ISSUE.paragraphs];
    const findings = scanSegments(texts.map((text) => ({ text, where: 'x' })));
    expect(findings.filter(({ severity }) => severity !== 'low')).toEqual([]);
  });
});

describe('test set eval', () => {
  test('lists and runs the bundle in development', async () => {
    expect(await run('evalFiles')).toEqual({ model: 'm', files: ['c09.txt'] });
    expect(await run('evalCase', { file: 'c09.txt' })).toMatchObject({
      hash: 'h',
    });
  });

  test('is closed in other environments', async () => {
    evalRun.dev = false;
    expect(await run('evalFiles')).toEqual({ model: null, files: [] });
    expect(await run('evalCase', { file: 'c09.txt' })).toEqual({
      refused: 'error',
    });
    expect(evalRun.evalCase).not.toHaveBeenCalled();
  });
});

test('consent errors reach Forge, others only the log', async () => {
  asUser.mockRejectedValue(new ConsentError());
  await expect(run('getTarget')).rejects.toThrow(ConsentError);
  asUser.mockRejectedValue(new Error('internal detail'));
  expect(await run('getTarget')).toEqual({ refused: 'error' });
  expect(report).toHaveBeenCalledWith('jira:settings', 'getTarget', {
    error: 'internal detail',
  });
});
