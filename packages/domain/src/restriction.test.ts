import { describe, expect, it } from 'vitest';
import type { Capability } from './capability.ts';
import { checkCapability, Restriction } from './restriction.ts';
import { unwrap } from './test-support.ts';

const details = {
  id: 'r-1',
  scope: 'transfers' as const,
  reason: 'Actividad inusual',
  authorId: 'admin',
  createdAt: 100,
  expiresAt: 200,
};
const temporary = unwrap(Restriction.create(details));
const total = unwrap(Restriction.create({ ...details, scope: 'all', expiresAt: null }));
const ALL: Capability[] = ['transfers', 'bill_payments', 'alias_change', 'login'];
const blockedBy = (restriction: Restriction, now: number) =>
  ALL.filter((capability) => !checkCapability([restriction], capability, now).ok);

describe('Restriction', () => {
  it('blocks only its own capability until the moment it expires', () => {
    expect(blockedBy(temporary, 199)).toEqual(['transfers']);
    expect(blockedBy(temporary, 200)).toEqual([]);
    expect(temporary.statusAt(200)).toBe('expired');
  });

  it('blocks everything when total and without expiration', () => {
    expect(blockedBy(total, Number.MAX_SAFE_INTEGER)).toEqual(ALL);
  });

  it('allows everything without restrictions', () => {
    expect(checkCapability([], 'login', 0).ok).toBe(true);
    expect(checkCapability([temporary], 'transfers', 150)).toEqual({
      ok: false,
      error: { code: 'CAPABILITY_BLOCKED', scope: 'transfers', expiresAt: 200 },
    });
  });

  it('tells about the one that ends last when there are several', () => {
    const longer = unwrap(Restriction.create({ ...details, expiresAt: 300 }));
    for (const [restrictions, expiresAt] of [
      [[temporary, longer], 300],
      [[longer, temporary], 300],
      [[longer, total, temporary], null],
    ] as const) {
      expect(checkCapability(restrictions, 'transfers', 150)).toMatchObject({
        error: { expiresAt },
      });
    }
  });

  it('is lifted once, only while active', () => {
    const lifted = unwrap(total.lift('admin-2', 300));
    expect(lifted.statusAt(300)).toBe('lifted');
    expect(lifted.lifted).toEqual({ authorId: 'admin-2', at: 300 });
    expect(blockedBy(lifted, 300)).toEqual([]);
    for (const inactive of [lifted, temporary]) {
      expect(inactive.lift('admin', 300)).toEqual({
        ok: false,
        error: { code: 'RESTRICTION_NOT_ACTIVE' },
      });
    }
  });

  it('requires a reason and a future expiration', () => {
    expect(Restriction.create({ ...details, reason: '  ' })).toEqual({
      ok: false,
      error: { code: 'REASON_REQUIRED' },
    });
    expect(Restriction.create({ ...details, expiresAt: 100 })).toEqual({
      ok: false,
      error: { code: 'INVALID_EXPIRATION' },
    });
  });
});
