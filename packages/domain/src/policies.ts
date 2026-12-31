import { CalendarDate, type Instant } from './calendar-date.ts';
import type { DomainError } from './errors.ts';
import { Money } from './money.ts';
import { err, ok, type Result } from './result.ts';

export const TRANSFER_LIMITS = {
  perTransfer: Money.ofMinor(1_000_000_00n),
  daily: Money.ofMinor(3_000_000_00n),
};
export const MAX_BALANCE_ADJUSTMENT = Money.ofMinor(10_000_000_00n);
const MAX_ALIAS_CHANGES_PER_YEAR = 10;
const RECENT_ALIAS_MS = 48 * 60 * 60 * 1000;

/** Never negative: lowering the limit could leave someone above it for the rest of the day. */
export function remainingDailyLimit(sentToday: Money): Money {
  const remaining = TRANSFER_LIMITS.daily.minus(sentToday);
  return remaining.isNegative() ? Money.zero : remaining;
}

/** `sentToday` covers the Argentine calendar day and excludes bill payments. */
export function checkTransfer(request: {
  readonly fromAccountId: string;
  readonly toAccountId: string;
  readonly amount: Money;
  readonly balance: Money;
  readonly sentToday: Money;
}): Result<void, DomainError> {
  const { amount, balance, sentToday } = request;
  if (request.fromAccountId === request.toAccountId) {
    return err({ code: 'ACCOUNT_IS_OWN' });
  }
  if (!amount.isPositive()) {
    return err({ code: 'INVALID_AMOUNT' });
  }
  if (amount.isGreaterThan(TRANSFER_LIMITS.perTransfer)) {
    return err({
      code: 'TRANSFER_LIMIT_EXCEEDED',
      limit: 'per_transfer',
      available: TRANSFER_LIMITS.perTransfer,
    });
  }
  const remainingToday = remainingDailyLimit(sentToday);
  if (amount.isGreaterThan(remainingToday)) {
    return err({ code: 'TRANSFER_LIMIT_EXCEEDED', limit: 'daily', available: remainingToday });
  }
  if (amount.isGreaterThan(balance)) {
    return err({ code: 'INSUFFICIENT_FUNDS', missing: amount.minus(balance) });
  }
  return ok(undefined);
}

/**
 * Removing more than the balance empties the account instead of failing, so the applied amount may
 * be smaller than the requested one. Confirmation and audit must show both.
 */
export function planBalanceAdjustment(request: {
  readonly actorAccountId: string | null;
  readonly targetAccountId: string;
  /** Positive adds money; negative removes it. */
  readonly requested: Money;
  readonly balance: Money;
  readonly reason: string;
}): Result<{ readonly requested: Money; readonly applied: Money }, DomainError> {
  const { requested, balance } = request;
  if (request.actorAccountId === request.targetAccountId) {
    return err({ code: 'ACCOUNT_IS_OWN' });
  }
  if (request.reason.trim() === '') {
    return err({ code: 'REASON_REQUIRED' });
  }
  if (requested.equals(Money.zero)) {
    return err({ code: 'INVALID_AMOUNT' });
  }
  const size = requested.isNegative() ? requested.negated() : requested;
  if (size.isGreaterThan(MAX_BALANCE_ADJUSTMENT)) {
    return err({ code: 'ADJUSTMENT_LIMIT_EXCEEDED' });
  }
  if (requested.isPositive() || !size.isGreaterThan(balance)) {
    return ok({ requested, applied: requested });
  }
  return balance.isPositive()
    ? ok({ requested, applied: balance.negated() })
    : err({ code: 'INSUFFICIENT_FUNDS', missing: size });
}

function changesInYearOf(previousChanges: readonly Instant[], now: Instant): number {
  const { year } = CalendarDate.inArgentina(now);
  return previousChanges.filter((at) => CalendarDate.inArgentina(at).year === year).length;
}

/** How many changes of alias the person has left in this calendar year. */
export function remainingAliasChanges(previousChanges: readonly Instant[], now: Instant): number {
  return Math.max(0, MAX_ALIAS_CHANGES_PER_YEAR - changesInYearOf(previousChanges, now));
}

/** Recovering a previous alias also counts as a change. Does not apply to the superuser. */
export function checkAliasChangeFrequency(
  previousChanges: readonly Instant[],
  now: Instant,
): Result<void, DomainError> {
  const today = CalendarDate.inArgentina(now);
  const changedToday = previousChanges.some((at) => CalendarDate.inArgentina(at).equals(today));
  return changedToday || remainingAliasChanges(previousChanges, now) === 0
    ? err({ code: 'ALIAS_CHANGE_LIMIT' })
    : ok(undefined);
}

/** People sending money are warned while the recipient's alias is this new. */
export function isRecentAlias(changedAt: Instant | null, now: Instant): boolean {
  return changedAt !== null && now - changedAt < RECENT_ALIAS_MS;
}

/** An alias stays tied forever to the account that first used it, even after it is replaced. */
export function checkAliasOwnership(
  creatorAccountId: string | null,
  accountId: string,
): Result<void, DomainError> {
  return creatorAccountId === null || creatorAccountId === accountId
    ? ok(undefined)
    : err({ code: 'ALIAS_TAKEN' });
}
