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
vi.mock('../store/store.js', () => ({ readItem }));
vi.mock('../log.js', () => ({ report }));
const { onBylineStatus } = await import('./resolver.js');

const clean = {
  summary: { severity: 'none', counts: { high: 0, medium: 0, low: 0 } },
  sources: [
    {
      source: 'body',
      counts: { high: 0, medium: 0, low: 0 },
      findings: [],
    },
  ],
};
const page = { extension: { content: { id: '2523137', type: 'page' } } };
const blog = { extension: { content: { id: '99', type: 'blogpost' } } };

beforeEach(() => {
  readItem.mockReset().mockResolvedValue(clean);
  report.mockReset();
});

test('reads the page of the context and ignores the payload', async () => {
  const payload = { content: { id: '666' }, item: '666' };
  const view = await defined.getItem({ context: page, payload });
  expect(readItem).toHaveBeenCalledWith({
    product: 'confluence',
    item: '2523137',
  });
  expect(view.severity).toBe('none');
});

test('blog posts are not read and never called safe', async () => {
  expect(await defined.getItem({ context: blog })).toEqual({
    unsupported: true,
  });
  expect((await onBylineStatus(blog)).title).toBe('Not checked');
  expect(readItem).not.toHaveBeenCalled();
});

test('an error is logged and its message is not sent to the browser', async () => {
  readItem.mockRejectedValue(new Error('internal detail'));
  expect(await defined.getItem({ context: page })).toEqual({ failed: true });
  expect(report).toHaveBeenCalledWith('confluence:byline', '2523137', {
    error: 'internal detail',
  });
});

test('a context without content is logged with its keys', async () => {
  const context = { extension: { type: 'confluence:contentBylineItem' } };
  expect(await defined.getItem({ context })).toEqual({ failed: true });
  expect(report).toHaveBeenCalledWith('confluence:byline', null, {
    error: 'no content in context: type',
  });
});

test('the label never claims a safe page when reading fails', async () => {
  expect((await onBylineStatus(page)).title).toBe('Safe for agents');
  readItem.mockRejectedValue(new Error('down'));
  expect((await onBylineStatus(page)).title).toBe('Check failed');
  expect(await onBylineStatus({})).toMatchObject({ title: 'Check failed' });
});
