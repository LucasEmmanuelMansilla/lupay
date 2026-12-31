import {
  CalendarDate,
  checkCapability,
  checkTransfer,
  err,
  LedgerTransaction,
  ok,
  type DomainError,
  type Instant,
  type Money,
  type Result,
  type TransferNote,
} from '@lupay/domain';
import type { Account, Actor, Dependencies, Store } from './ports.ts';
import { findReplay } from './replay.ts';

type TransferRequest = {
  readonly toAccountId: string;
  readonly amount: Money;
  readonly note: TransferNote;
  readonly idempotencyKey: string;
};

/** The rules, against the data of this moment. To move money, lock both accounts before. */
export async function checkTransferNow(
  store: Store,
  request: {
    readonly userId: string;
    readonly payerId: string;
    readonly toAccountId: string;
    readonly amount: Money;
    readonly at: Instant;
  },
): Promise<
  Result<
    { readonly recipient: Account; readonly alias: string; readonly balance: Money },
    DomainError
  >
> {
  const { userId, payerId, toAccountId, amount, at } = request;
  const restrictions = await store.restrictions.ofUser(userId);
  const capability = checkCapability(restrictions, 'transfers', at);
  if (!capability.ok) {
    return capability;
  }
  const recipient = await store.accounts.byId(toAccountId);
  if (!recipient?.alias || (recipient.kind !== 'user' && recipient.kind !== 'external')) {
    return err({ code: 'RECIPIENT_NOT_FOUND' });
  }
  const balance = await store.ledger.balanceOf(payerId);
  const allowed = checkTransfer({
    fromAccountId: payerId,
    toAccountId,
    amount,
    balance,
    sentToday: await store.ledger.transferredOn(payerId, CalendarDate.inArgentina(at)),
  });
  return allowed.ok ? ok({ recipient, alias: recipient.alias, balance }) : allowed;
}

/** Moves the money inside a transaction that is already open. */
export async function transferIn(
  deps: Pick<Dependencies, 'now' | 'newId'>,
  store: Store,
  actor: Actor,
  request: TransferRequest,
): Promise<Result<{ readonly transactionId: string }, DomainError>> {
  const { toAccountId, amount, note } = request;
  const payer = await store.accounts.ofUser(actor.userId);
  if (!payer) {
    return err({ code: 'ACCOUNT_NOT_FOUND' });
  }
  await store.accounts.lock([payer.id, toAccountId]);

  const idempotencyKey = `${actor.userId}:${request.idempotencyKey}`;
  const replay = await findReplay(
    store,
    idempotencyKey,
    (previous) =>
      previous.transaction.kind === 'transfer' &&
      previous.note === note.value &&
      previous.transaction.entries.some(
        (entry) => entry.accountId === toAccountId && entry.amount.equals(amount),
      ),
  );
  if (replay) {
    return replay;
  }

  const now = deps.now();
  // After locking: the balance and the alias could have changed while waiting.
  const checked = await checkTransferNow(store, {
    userId: actor.userId,
    payerId: payer.id,
    toAccountId,
    amount,
    at: now,
  });
  if (!checked.ok) {
    return checked;
  }

  const transaction = LedgerTransaction.create({
    id: deps.newId(),
    idempotencyKey,
    kind: 'transfer',
    occurredAt: now,
    entries: [
      { accountId: payer.id, amount: amount.negated() },
      { accountId: toAccountId, amount },
    ],
  });
  if (!transaction.ok) {
    return transaction;
  }
  const transactionId = transaction.value.id;
  await store.ledger.append(transaction.value, note);
  await store.contacts.recordTransfer({
    ownerAccountId: payer.id,
    contactAccountId: toAccountId,
    alias: checked.value.alias,
    at: now,
  });
  await store.audit.append({
    occurredAt: now,
    actorUserId: actor.userId,
    channel: actor.channel,
    action: 'transfer',
    accountId: payer.id,
    previousValue: null,
    newValue: { transactionId, toAccountId, amountMinor: amount.minor.toString() },
  });
  return ok({ transactionId });
}

/** On its own, for the seed and the tests. People only get here through a confirmed intent. */
export const transfer =
  (deps: Dependencies) =>
  (
    actor: Actor,
    request: TransferRequest,
  ): Promise<Result<{ readonly transactionId: string }, DomainError>> =>
    deps.atomically((store) => transferIn(deps, store, actor, request));
