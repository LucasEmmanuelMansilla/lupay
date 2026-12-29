import { expect, it } from 'vitest';
import { err, ok } from './index.ts';

it('distinguishes success from failure without exceptions', () => {
  expect(ok(1)).toEqual({ ok: true, value: 1 });
  expect(err('INSUFFICIENT_FUNDS')).toEqual({ ok: false, error: 'INSUFFICIENT_FUNDS' });
});
