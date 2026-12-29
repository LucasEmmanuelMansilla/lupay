import type { Instant } from './calendar-date.ts';
import type { DomainError } from './errors.ts';
import { Money } from './money.ts';
import { err, ok, type Result } from './result.ts';

const SYSTEM_ACCOUNT_PREFIX = 'system:';
export const ADJUSTMENTS_ACCOUNT_ID = 'system:adjustments';

export type LedgerEntry = {
  readonly accountId: string;
  /** Positive credits the account; negative debits it. */
  readonly amount: Money;
};

type TransactionDetails = {
  readonly id: string;
  readonly idempotencyKey: string;
  readonly kind: 'transfer' | 'bill_payment' | 'adjustment' | 'reversal';
  readonly occurredAt: Instant;
  readonly entries: readonly LedgerEntry[];
};

/** A balanced transaction. It is immutable: mistakes are fixed with a reversal (INV-2). */
export class LedgerTransaction {
  readonly id: string;
  readonly idempotencyKey: string;
  readonly kind: TransactionDetails['kind'];
  readonly occurredAt: Instant;
  readonly entries: readonly LedgerEntry[];
  readonly reverses: string | null;

  private constructor(details: TransactionDetails, reverses: string | null) {
    this.id = details.id;
    this.idempotencyKey = details.idempotencyKey;
    this.kind = details.kind;
    this.occurredAt = details.occurredAt;
    this.entries = Object.freeze(details.entries.map((entry) => Object.freeze({ ...entry })));
    this.reverses = reverses;
    Object.freeze(this);
  }

  static create(
    details: TransactionDetails & {
      readonly kind: Exclude<TransactionDetails['kind'], 'reversal'>;
    },
  ): Result<LedgerTransaction, DomainError> {
    const { entries } = details;
    const sum = entries.reduce((total, entry) => total.plus(entry.amount), Money.zero);
    const accounts = new Set(entries.map((entry) => entry.accountId));
    const isBalanced =
      entries.length >= 2 &&
      accounts.size === entries.length &&
      entries.every((entry) => !entry.amount.equals(Money.zero)) &&
      sum.equals(Money.zero);
    return isBalanced
      ? ok(new LedgerTransaction(details, null))
      : err({ code: 'TRANSACTION_UNBALANCED' });
  }

  reversedBy(
    details: Pick<TransactionDetails, 'id' | 'idempotencyKey' | 'occurredAt'>,
  ): LedgerTransaction {
    const entries = this.entries.map(({ accountId, amount }) => ({
      accountId,
      amount: amount.negated(),
    }));
    return new LedgerTransaction({ ...details, kind: 'reversal', entries }, this.id);
  }

  /** Same operation, regardless of the id and time assigned to each attempt. */
  isSameOperationAs(other: LedgerTransaction): boolean {
    return (
      this.kind === other.kind &&
      this.reverses === other.reverses &&
      this.entries.length === other.entries.length &&
      this.entries.every((entry) =>
        other.entries.some(
          ({ accountId, amount }) => accountId === entry.accountId && amount.equals(entry.amount),
        ),
      )
    );
  }
}

type Posting = {
  readonly ledger: Ledger;
  /** The original transaction when the idempotency key had already been used (INV-5). */
  readonly transaction: LedgerTransaction;
};

/** Append-only double-entry ledger. Each posting returns a new ledger and never alters history. */
export class Ledger {
  static readonly empty = new Ledger([]);

  readonly transactions: readonly LedgerTransaction[];

  private constructor(transactions: readonly LedgerTransaction[]) {
    this.transactions = Object.freeze(transactions);
  }

  balanceOf(accountId: string): Money {
    return this.transactions
      .flatMap((transaction) => transaction.entries)
      .filter((entry) => entry.accountId === accountId)
      .reduce((total, entry) => total.plus(entry.amount), Money.zero);
  }

  post(transaction: LedgerTransaction): Result<Posting, DomainError> {
    const previous = this.transactions.find(
      ({ idempotencyKey }) => idempotencyKey === transaction.idempotencyKey,
    );
    if (previous) {
      return previous.isSameOperationAs(transaction)
        ? ok({ ledger: this, transaction: previous })
        : err({ code: 'IDEMPOTENCY_CONFLICT' });
    }
    if (this.transactions.some(({ id }) => id === transaction.id)) {
      return err({ code: 'TRANSACTION_ALREADY_EXISTS' });
    }
    const reversalError = this.#checkReversal(transaction);
    if (reversalError) {
      return err(reversalError);
    }
    const fundsError = this.#checkFunds(transaction);
    if (fundsError) {
      return err(fundsError);
    }
    return ok({ ledger: new Ledger([...this.transactions, transaction]), transaction });
  }

  #checkReversal(transaction: LedgerTransaction): DomainError | null {
    const { reverses } = transaction;
    if (reverses === null) {
      return null;
    }
    const original = this.transactions.find(({ id }) => id === reverses);
    if (!original) {
      return { code: 'TRANSACTION_NOT_FOUND' };
    }
    // Compared with the posted original: the reversal may come from another object with its id.
    if (!transaction.isSameOperationAs(original.reversedBy(transaction))) {
      return { code: 'REVERSAL_MISMATCH' };
    }
    return this.transactions.some((posted) => posted.reverses === reverses)
      ? { code: 'TRANSACTION_ALREADY_REVERSED' }
      : null;
  }

  /** Only internal system accounts may go negative (INV-4). */
  #checkFunds({ entries }: LedgerTransaction): DomainError | null {
    for (const { accountId, amount } of entries) {
      const balance = this.balanceOf(accountId).plus(amount);
      if (
        amount.isNegative() &&
        balance.isNegative() &&
        !accountId.startsWith(SYSTEM_ACCOUNT_PREFIX)
      ) {
        return { code: 'INSUFFICIENT_FUNDS', missing: balance.negated() };
      }
    }
    return null;
  }
}
