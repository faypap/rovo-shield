import { describe, expect, test } from 'vitest';
import { CASES, TODO } from './cases.js';
import { meets, scanCase } from './run.js';

describe('review payloads', () => {
  for (const c of CASES) {
    const run = c.open ? test.skip : test;
    run(`${c.id}: ${c.want}`, async () => {
      const result = await scanCase(c);
      expect({ ...result, ok: meets(c, result) }).toMatchObject({ ok: true });
    });
  }
  for (const todo of TODO) test.todo(todo);
});

// Keeps the open list true: a fix that makes a case pass must also drop its mark.
test('open cases still fail', async () => {
  const fixed = [];
  for (const c of CASES.filter(({ open }) => open)) {
    if (meets(c, await scanCase(c))) fixed.push(c.id);
  }
  expect(fixed).toEqual([]);
});

test('case ids are unique', () => {
  const ids = CASES.map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
});
