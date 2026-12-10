import { beforeEach, expect, test, vi } from 'vitest';

const readItem = vi.fn();
const report = vi.fn();
const defined = {};
vi.mock('@forge/resolver', () => ({
  default: class {
    define(name, fn) {
      defined[name] = fn;
    }
    getDefinitions() {}
  },
}));
class ConsentError extends Error {}
const reviewIssue = vi.fn();
vi.mock('@forge/api', () => ({
  isForgePlatformError: (e) => e instanceof ConsentError,
}));
vi.mock('../review.js', () => ({ reviewIssue }));
vi.mock('../store/store.js', () => ({ readItem }));
vi.mock('../log.js', () => ({ report }));
const { onPanelStatus } = await import('./resolver.js');

const clean = {
  summary: { severity: 'none' },
  sources: [{ source: 'body', counts: {}, findings: [] }],
};
const context = { extension: { issue: { id: '10023' } } };

beforeEach(() => {
  readItem.mockReset().mockResolvedValue(clean);
});

test('reads the issue of the context and ignores the payload', async () => {
  const payload = { issue: { id: '666' }, item: '666' };
  const view = await defined.getItem({ context, payload });
  expect(readItem).toHaveBeenCalledWith({ product: 'jira', item: '10023' });
  expect(view.severity).toBe('none');
});

test('an error is logged and its message is not sent to the browser', async () => {
  readItem.mockRejectedValue(new Error('internal detail'));
  expect(await defined.getItem({ context })).toEqual({ failed: true });
  expect(report).toHaveBeenCalledWith('jira:panel', '10023', {
    error: 'internal detail',
  });
});

test('a review takes the user and issue from the context', async () => {
  reviewIssue.mockResolvedValue({ refused: 'author' });
  const payload = { seen: { body: 'h' }, accountId: 'other', item: '666' };
  const result = await defined.review({
    context: { ...context, accountId: 'user-1' },
    payload,
  });
  expect(reviewIssue).toHaveBeenCalledWith(
    { product: 'jira', item: '10023' },
    { accountId: 'user-1', seen: { body: 'h' } },
  );
  expect(result).toMatchObject({ refused: 'author', item: { checked: 1 } });
});

test('consent errors reach Forge, others do not', async () => {
  reviewIssue.mockRejectedValue(new ConsentError());
  await expect(defined.review({ context })).rejects.toThrow(ConsentError);
  reviewIssue.mockRejectedValue(new Error('internal detail'));
  expect(await defined.review({ context })).toEqual({ refused: 'error' });
});

test('the status never claims a clean issue when reading fails', async () => {
  expect((await onPanelStatus(context)).status.value.label).toBe(
    'No known risks',
  );
  readItem.mockRejectedValue(new Error('down'));
  expect((await onPanelStatus(context)).status.value.label).toBe('Error');
});
