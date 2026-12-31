import {
  CalendarDate,
  checkCapability,
  err,
  LedgerTransaction,
  ok,
  TransferNote,
  type Bill,
  type DomainError,
  type Instant,
  type Money,
  type Result,
} from '@lupay/domain';
import type { Actor, Dependencies, Store } from './ports.ts';
import { findReplay } from './replay.ts';

type PayBillRequest = {
  readonly billId: string;
  readonly billerAccountId: string;
  /** What the person saw. If the first due date passed since then, the payment is rejected. */
  readonly amount: Money;
  readonly idempotencyKey: string;
};

/** The rules, against the data of this moment. To move money, lock the account before. */
export async function checkBillPayment(
  store: Store,
  request: {
    readonly userId: string;
    readonly payerId: string;
    readonly bill: Bill;
    readonly at: Instant;
  },
): Promise<Result<{ readonly due: Money; readonly balance: Money }, DomainError>> {
  const { userId, payerId, bill, at } = request;
  const restrictions = await store.restrictions.ofUser(userId);
  const capability = checkCapability(restrictions, 'bill_payments', at);
  if (!capability.ok) {
    return capability;
  }
  const due = bill.amountDueOn(CalendarDate.inArgentina(at));
  if (!due.ok) {
    return due;
  }
  const balance = await store.ledger.balanceOf(payerId);
  return due.value.isGreaterThan(balance)
    ? err({ code: 'INSUFFICIENT_FUNDS', missing: due.value.minus(balance) })
    : ok({ due: due.value, balance });
}

/** Pays inside a transaction that is already open. */
export async function payBillIn(
  deps: Pick<Dependencies, 'now' | 'newId'>,
  store: Store,
  actor: Actor,
  request: PayBillRequest,
): Promise<Result<{ readonly transactionId: string }, DomainError>> {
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
  const checked = await checkBillPayment(store, {
    userId: actor.userId,
    payerId: payer.id,
    bill,
    at: now,
  });
  if (!checked.ok) {
    return checked;
  }
  if (!checked.value.due.equals(amount)) {
    return err({ code: 'INVALID_AMOUNT' });
  }

  const transactionId = deps.newId();
  const paid = bill.pay(CalendarDate.inArgentina(now), transactionId);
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
}

/** On its own, for the tests. People only get here through a confirmed intent. */
export const payBill =
  (deps: Dependencies) =>
  (
    actor: Actor,
    request: PayBillRequest,
  ): Promise<Result<{ readonly transactionId: string }, DomainError>> =>
    deps.atomically((store) => payBillIn(deps, store, actor, request));
