import { beforeEach, describe, expect, test, vi } from 'vitest';

const requestJira = vi.fn();
const readItem = vi.fn();
const data = new Map();
vi.mock('@forge/api', () => ({
  default: { asApp: () => ({ requestJira }) },
  route: (parts, ...values) => String.raw({ raw: parts }, ...values),
}));
vi.mock('@forge/kvs', () => ({
  kvs: {
    get: async (key) => data.get(key),
    set: async (key, value) => void data.set(key, value),
  },
}));
vi.mock('./store/store.js', () => ({ readItem }));
const { publishStatus, statusOf } = await import('./status.js');

const ref = { product: 'jira', item: '10023' };
const summary = (severity, extra) => ({
  severity,
  counts: { high: 0, medium: 0, low: 0, [severity]: 1 },
  sources: 1,
  reviewed: false,
  ...extra,
});
const NONE = { severity: 'none', counts: { high: 0, medium: 0, low: 0 } };
const publish = (value) => {
  readItem.mockResolvedValue({ summary: value });
  return publishStatus(ref);
};
const calls = () =>
  requestJira.mock.calls.map(([path, { body }]) => [path, JSON.parse(body)]);
const respond = (status) => ({
  ok: status < 300,
  status,
  text: async () => 'reason',
});

beforeEach(() => {
  data.clear();
  requestJira.mockReset().mockResolvedValue(respond(204));
});

test.each([
  ['high', true],
  ['medium', true],
  ['low', false],
  ['none', false],
])('%s flagged: %s', (severity, flagged) => {
  expect(statusOf(summary(severity)).flagged).toBe(flagged);
});

describe('publishStatus', () => {
  test('writes the label and property in one edit', async () => {
    expect(await publish(summary('high'))).toBe(true);
    expect(calls()).toEqual([
      [
        '/rest/api/3/issue/10023',
        {
          update: { labels: [{ add: 'prompt-injection-risk' }] },
          properties: [
            {
              key: 'rovoShield',
              value: {
                severity: 'high',
                high: 1,
                medium: 0,
                low: 0,
                reviewed: false,
              },
            },
          ],
        },
      ],
    ]);
  });

  test('the same status is not written twice', async () => {
    await publish(summary('high'));
    expect(await publish(summary('high'))).toBe(false);
    expect(requestJira).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['low', summary('low')],
    ['clean', { ...NONE, reviewed: false }],
  ])('an issue that was never flagged is left alone: %s', async (_, value) => {
    expect(await publish(value)).toBe(false);
    expect(requestJira).not.toHaveBeenCalled();
  });

  test.each([
    ['fixed', false],
    ['reviewed', true],
  ])('the label goes away when the text is %s', async (_, reviewed) => {
    await publish(summary('high'));
    await publish({ ...NONE, reviewed });
    expect(calls()[1][1]).toMatchObject({
      update: { labels: [{ remove: 'prompt-injection-risk' }] },
      properties: [{ value: { severity: 'none', reviewed } }],
    });
  });

  test('a project without labels still gets the property', async () => {
    requestJira.mockResolvedValueOnce(respond(400));
    expect(await publish(summary('high'))).toBe(true);
    expect(calls()[1]).toEqual([
      '/rest/api/3/issue/10023/properties/rovoShield',
      { severity: 'high', high: 1, medium: 0, low: 0, reviewed: false },
    ]);
  });

  test('a failed write is thrown and tried again next time', async () => {
    requestJira.mockResolvedValueOnce(respond(403));
    await expect(publish(summary('high'))).rejects.toThrow('403 reason');
    expect(requestJira).toHaveBeenCalledTimes(1);
    expect(await publish(summary('high'))).toBe(true);
  });
});
