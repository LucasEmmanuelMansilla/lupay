import { err, ok, type DomainError, type LedgerTransaction, type Result } from '@lupay/domain';
import type { Store } from './ports.ts';

/**
 * Looks for a previous attempt with the same idempotency key (INV-5). Call it with the payer's
 * account locked, so that two simultaneous attempts cannot both miss each other.
 */
export async function findReplay(
  store: Store,
  idempotencyKey: string,
  isSameRequest: (previous: {
    readonly transaction: LedgerTransaction;
    readonly note: string;
  }) => boolean,
): Promise<Result<{ readonly transactionId: string }, DomainError> | null> {
  const previous = await store.ledger.findByKey(idempotencyKey);
  if (!previous) {
    return null;
  }
  return isSameRequest(previous)
    ? ok({ transactionId: previous.transaction.id })
    : err({ code: 'IDEMPOTENCY_CONFLICT' });
}
