import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Money } from './money.ts';
import {
  checkAliasChangeFrequency,
  checkAliasOwnership,
  checkTransfer,
  isRecentAlias,
  MAX_BALANCE_ADJUSTMENT,
  planBalanceAdjustment,
  remainingAliasChanges,
  remainingDailyLimit,
  TRANSFER_LIMITS,
} from './policies.ts';

const cent = Money.ofMinor(1n);
const plenty = Money.ofMinor(10n ** 12n);

describe('checkTransfer', () => {
  const request = {
    fromAccountId: 'ana',
    toAccountId: 'beto',
    amount: TRANSFER_LIMITS.perTransfer,
    balance: plenty,
    sentToday: TRANSFER_LIMITS.daily.minus(TRANSFER_LIMITS.perTransfer),
  };

  it('accepts exactly the limit per transfer and per day', () => {
    expect(checkTransfer(request).ok).toBe(true);
  });

  it.each([
    ['own account', { toAccountId: 'ana' }, { code: 'ACCOUNT_IS_OWN' }],
    ['zero', { amount: Money.zero }, { code: 'INVALID_AMOUNT' }],
    ['a negative amount', { amount: cent.negated() }, { code: 'INVALID_AMOUNT' }],
    [
      'one cent over the limit per transfer',
      { amount: TRANSFER_LIMITS.perTransfer.plus(cent) },
      {
        code: 'TRANSFER_LIMIT_EXCEEDED',
        limit: 'per_transfer',
        available: TRANSFER_LIMITS.perTransfer,
      },
    ],
    [
      'one cent over the daily limit',
      { sentToday: request.sentToday.plus(cent) },
      {
        code: 'TRANSFER_LIMIT_EXCEEDED',
        limit: 'daily',
        available: TRANSFER_LIMITS.perTransfer.minus(cent),
      },
    ],
    [
      'a day already above the limit',
      { sentToday: TRANSFER_LIMITS.daily.plus(cent) },
      { code: 'TRANSFER_LIMIT_EXCEEDED', limit: 'daily', available: Money.zero },
    ],
    [
      'one cent over the balance',
      { balance: request.amount.minus(cent) },
      { code: 'INSUFFICIENT_FUNDS', missing: cent },
    ],
  ])('rejects %s', (_name, change, error) => {
    expect(checkTransfer({ ...request, ...change })).toEqual({ ok: false, error });
  });
});

describe('planBalanceAdjustment', () => {
  const request = {
    actorAccountId: null,
    targetAccountId: 'ana',
    requested: Money.ofMinor(-500n),
    balance: Money.ofMinor(300n),
    reason: 'Corrección',
  };

  it('never leaves a negative balance nor moves more than requested', async () => {
    const limit = MAX_BALANCE_ADJUSTMENT.minor;
    await fc.assert(
      fc.property(
        fc.bigInt({ min: -limit, max: limit }).map((minor) => Money.ofMinor(minor)),
        fc.bigInt({ min: 0n, max: limit }).map((minor) => Money.ofMinor(minor)),
        (requested, balance) => {
          const plan = planBalanceAdjustment({ ...request, requested, balance });
          if (!plan.ok) {
            expect(requested.isPositive()).toBe(false);
            return;
          }
          const { applied } = plan.value;
          expect(balance.plus(applied).isNegative()).toBe(false);
          expect(applied.isNegative()).toBe(requested.isNegative());
          expect(applied.minor ** 2n <= requested.minor ** 2n).toBe(true);
        },
      ),
    );
  });

  it('empties the account when asked to remove more than it has', () => {
    expect(planBalanceAdjustment(request)).toEqual({
      ok: true,
      value: { requested: request.requested, applied: Money.ofMinor(-300n) },
    });
  });

  it.each([
    ['their own account', { actorAccountId: 'ana' }, { code: 'ACCOUNT_IS_OWN' }],
    ['no reason', { reason: ' ' }, { code: 'REASON_REQUIRED' }],
    ['zero', { requested: Money.zero }, { code: 'INVALID_AMOUNT' }],
    [
      'too much added',
      { requested: MAX_BALANCE_ADJUSTMENT.plus(cent) },
      { code: 'ADJUSTMENT_LIMIT_EXCEEDED' },
    ],
    [
      'too much removed',
      { requested: MAX_BALANCE_ADJUSTMENT.plus(cent).negated() },
      { code: 'ADJUSTMENT_LIMIT_EXCEEDED' },
    ],
    [
      'an empty account',
      { balance: Money.zero },
      { code: 'INSUFFICIENT_FUNDS', missing: Money.ofMinor(500n) },
    ],
  ])('rejects %s', (_name, change, error) => {
    expect(planBalanceAdjustment({ ...request, ...change })).toEqual({ ok: false, error });
  });
});

describe('alias changes', () => {
  const at = (text: string) => Date.parse(text);
  const tenIn = (year: string) =>
    Array.from({ length: 10 }, (_, i) => at(`${year}-03-${(i + 10).toString()}T12:00:00Z`));
  const limit = { ok: false, error: { code: 'ALIAS_CHANGE_LIMIT' } };

  it('allows one change per Argentine day', () => {
    const previous = [at('2026-06-02T02:00:00Z')]; // 23:00 on June 1 in Buenos Aires
    expect(checkAliasChangeFrequency(previous, at('2026-06-02T02:59:00Z'))).toEqual(limit);
    expect(checkAliasChangeFrequency(previous, at('2026-06-02T03:00:00Z')).ok).toBe(true);
  });

  it('allows ten changes per calendar year', () => {
    const changes = tenIn('2026');
    expect(checkAliasChangeFrequency(changes.slice(1), at('2026-12-01T12:00:00Z')).ok).toBe(true);
    expect(checkAliasChangeFrequency(changes, at('2027-01-01T02:59:00Z'))).toEqual(limit);
    expect(checkAliasChangeFrequency(changes, at('2027-01-01T03:00:00Z')).ok).toBe(true);
  });

  it('says how many changes are left in the calendar year', () => {
    const changes = tenIn('2026');
    expect(remainingAliasChanges([], at('2026-12-01T12:00:00Z'))).toBe(10);
    expect(remainingAliasChanges(changes.slice(3), at('2026-12-01T12:00:00Z'))).toBe(3);
    expect(remainingAliasChanges([...changes, ...changes], at('2027-01-01T02:59:00Z'))).toBe(0);
    expect(remainingAliasChanges(changes, at('2027-01-01T03:00:00Z'))).toBe(10);
  });

  it('lets only the original owner use an alias again', () => {
    expect(checkAliasOwnership(null, 'ana').ok).toBe(true);
    expect(checkAliasOwnership('ana', 'ana').ok).toBe(true);
    expect(checkAliasOwnership('beto', 'ana')).toEqual({
      ok: false,
      error: { code: 'ALIAS_TAKEN' },
    });
  });
});

it('the remaining daily limit never goes below zero', () => {
  expect(remainingDailyLimit(cent)).toEqual(TRANSFER_LIMITS.daily.minus(cent));
  expect(remainingDailyLimit(plenty)).toEqual(Money.zero);
});

it('an alias is recent for 48 hours, and never if it is the first one', () => {
  const hour = 60 * 60 * 1000;
  expect(isRecentAlias(0, 48 * hour - 1)).toBe(true);
  expect(isRecentAlias(0, 48 * hour)).toBe(false);
  expect(isRecentAlias(null, 0)).toBe(false);
});
