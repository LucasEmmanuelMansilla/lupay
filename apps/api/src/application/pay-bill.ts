import {
  CalendarDate,
  checkCapability,
  err,
  LedgerTransaction,
  ok,
  TransferNote,
  type DomainError,
  type Money,
  type Result,
} from '@lupay/domain';
import type { Actor, Dependencies } from './ports.ts';
import { findReplay } from './replay.ts';

type PayBillRequest = {
  readonly billId: string;
  readonly billerAccountId: string;
  /** What the person saw. If the first due date passed since then, the payment is rejected. */
  readonly amount: Money;
  readonly idempotencyKey: string;
};

/** Until M5 adds signed confirmations, no route may reach this use case. */
export const payBill =
  (deps: Dependencies) =>
  (
    actor: Actor,
    request: PayBillRequest,
  ): Promise<Result<{ readonly transactionId: string }, DomainError>> =>
    deps.atomically(async (store) => {
      const { billId, billerAccountId, amount } = request;
      const payer = await store.accounts.ofUser(actor.userId);
      if (!payer) {
        return err({ code: 'ACCOUNT_NOT_FOUND' });
      }
      await store.accounts.lock([payer.id, billerAccountId]);
      const accountBill = await store.bills.lock(billId, payer.id);
      if (accountBill?.billerAccountId !== billerAccountId) {
        return err({ code: 'BILL_NOT_FOUND' });
      }
      const { bill } = accountBill;

      const idempotencyKey = `${actor.userId}:${request.idempotencyKey}`;
      const replay = await findReplay(
        store,
        idempotencyKey,
        ({ transaction }) => bill.payment?.transactionId === transaction.id,
      );
      if (replay) {
        return replay;
      }

      const now = deps.now();
      const restrictions = await store.restrictions.ofUser(actor.userId);
      const capability = checkCapability(restrictions, 'bill_payments', now);
      if (!capability.ok) {
        return capability;
      }
      const today = CalendarDate.inArgentina(now);
      const due = bill.amountDueOn(today);
      if (!due.ok) {
        return due;
      }
      if (!due.value.equals(amount)) {
        return err({ code: 'INVALID_AMOUNT' });
      }
      const balance = await store.ledger.balanceOf(payer.id);
      if (amount.isGreaterThan(balance)) {
        return err({ code: 'INSUFFICIENT_FUNDS', missing: amount.minus(balance) });
      }

      const transactionId = deps.newId();
      const paid = bill.pay(today, transactionId);
      if (!paid.ok) {
        return paid;
      }
      const transaction = LedgerTransaction.create({
        id: transactionId,
        idempotencyKey,
        kind: 'bill_payment',
        occurredAt: now,
        entries: [
          { accountId: payer.id, amount: amount.negated() },
          { accountId: billerAccountId, amount },
        ],
      });
      if (!transaction.ok) {
        return transaction;
      }
      await store.ledger.append(transaction.value, TransferNote.empty);
      await store.bills.markPaid(paid.value);
      await store.audit.append({
        occurredAt: now,
        actorUserId: actor.userId,
        channel: actor.channel,
        action: 'bill_payment',
        accountId: payer.id,
        previousValue: null,
        newValue: { transactionId, billId, amountMinor: amount.minor.toString() },
      });
      return ok({ transactionId });
    });
