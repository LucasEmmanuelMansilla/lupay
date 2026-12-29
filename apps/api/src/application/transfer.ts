import {
  CalendarDate,
  checkCapability,
  checkTransfer,
  err,
  LedgerTransaction,
  ok,
  type DomainError,
  type Money,
  type Result,
  type TransferNote,
} from '@lupay/domain';
import type { Actor, Dependencies } from './ports.ts';
import { findReplay } from './replay.ts';

type TransferRequest = {
  readonly toAccountId: string;
  readonly amount: Money;
  readonly note: TransferNote;
  readonly idempotencyKey: string;
};

/** Moves the money. Until M5 adds signed confirmations, no route may reach this use case. */
export const transfer =
  (deps: Dependencies) =>
  (
    actor: Actor,
    request: TransferRequest,
  ): Promise<Result<{ readonly transactionId: string }, DomainError>> =>
    deps.atomically(async (store) => {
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
      const restrictions = await store.restrictions.ofUser(actor.userId);
      const capability = checkCapability(restrictions, 'transfers', now);
      if (!capability.ok) {
        return capability;
      }
      // Read after locking: its alias could have changed while waiting.
      const recipient = await store.accounts.byId(toAccountId);
      if (!recipient?.alias || (recipient.kind !== 'user' && recipient.kind !== 'external')) {
        return err({ code: 'RECIPIENT_NOT_FOUND' });
      }
      const allowed = checkTransfer({
        fromAccountId: payer.id,
        toAccountId,
        amount,
        balance: await store.ledger.balanceOf(payer.id),
        sentToday: await store.ledger.transferredOn(payer.id, CalendarDate.inArgentina(now)),
      });
      if (!allowed.ok) {
        return allowed;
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
        alias: recipient.alias,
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
    });
