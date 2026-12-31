import {
  CalendarDate,
  checkAliasOwnership,
  err,
  isRecentAlias,
  Money,
  ok,
  TransferNote,
  type Capability,
  type DomainError,
  type Instant,
  type Result,
} from '@lupay/domain';
import { viewBill, type BillView } from './account-queries.ts';
import { changeAliasIn, checkAliasChange } from './change-alias.ts';
import { checkBillPayment, payBillIn } from './pay-bill.ts';
import type { Account, Actor, Dependencies, OperationContent, Store } from './ports.ts';
import type { RecipientCandidate } from './search-recipients.ts';
import { checkTransferNow, transferIn } from './transfer.ts';

/** What is asked for, with the destination already resolved to an account. */
export type OperationRequest =
  | {
      readonly kind: 'transfer';
      readonly toAccountId: string;
      readonly amount: Money;
      readonly note: TransferNote;
    }
  | { readonly kind: 'bill_payment'; readonly billId: string }
  | { readonly kind: 'alias_change'; readonly alias: string };

/** Everything the person sees before confirming, and later in the receipt. */
export type OperationView =
  | {
      readonly kind: 'transfer';
      readonly amount: Money;
      readonly note: string;
      readonly recipient: RecipientCandidate;
      readonly balanceBefore: Money;
      readonly balanceAfter: Money;
    }
  | {
      readonly kind: 'bill_payment';
      readonly amount: Money;
      readonly bill: BillView;
      readonly balanceBefore: Money;
      readonly balanceAfter: Money;
    }
  | {
      readonly kind: 'alias_change';
      readonly currentAlias: string;
      readonly nextAlias: string;
      /** Not counting this one. */
      readonly changesLeftThisYear: number;
    };

type OperationPlan = {
  readonly content: OperationContent;
  readonly view: OperationView;
  readonly capability: Capability;
  /** What it is about. Two plans with the same subject replace each other. */
  readonly subject: string;
  readonly targetAccountId: string | null;
};

type PlanInput = {
  readonly store: Store;
  readonly userId: string;
  readonly own: Account;
  readonly at: Instant;
};

async function planTransfer(
  { store, userId, own, at }: PlanInput,
  request: Extract<OperationRequest, { kind: 'transfer' }>,
): Promise<Result<OperationPlan, DomainError>> {
  const { toAccountId, amount, note } = request;
  const checked = await checkTransferNow(store, {
    userId,
    payerId: own.id,
    toAccountId,
    amount,
    at,
  });
  if (!checked.ok) {
    return checked;
  }
  const { recipient, alias, balance } = checked.value;
  const contacts = await store.contacts.ofAccount(own.id);
  return ok({
    capability: 'transfers',
    subject: `transfer:${toAccountId}`,
    targetAccountId: toAccountId,
    content: {
      kind: 'transfer',
      toAccountId,
      toHolderName: recipient.holderName,
      toAlias: alias,
      toIdentifier: recipient.identifier?.value ?? '',
      amountMinor: amount.minor.toString(),
      note: note.value,
    },
    view: {
      kind: 'transfer',
      amount,
      note: note.value,
      recipient: {
        account: recipient,
        isNew: !contacts.some(({ account }) => account.id === toAccountId),
        hasRecentAlias: isRecentAlias(recipient.aliasChangedAt, at),
      },
      balanceBefore: balance,
      balanceAfter: balance.minus(amount),
    },
  });
}

async function planBillPayment(
  { store, userId, own, at }: PlanInput,
  { billId }: Extract<OperationRequest, { kind: 'bill_payment' }>,
): Promise<Result<OperationPlan, DomainError>> {
  const item = (await store.bills.ofAccount(own.id)).find(({ bill }) => bill.details.id === billId);
  if (!item) {
    return err({ code: 'BILL_NOT_FOUND' });
  }
  const checked = await checkBillPayment(store, { userId, payerId: own.id, bill: item.bill, at });
  if (!checked.ok) {
    return checked;
  }
  const { due: amount, balance } = checked.value;
  return ok({
    capability: 'bill_payments',
    subject: `bill:${billId}`,
    targetAccountId: item.billerAccountId,
    content: {
      kind: 'bill_payment',
      billId,
      billerAccountId: item.billerAccountId,
      amountMinor: amount.minor.toString(),
    },
    view: {
      kind: 'bill_payment',
      amount,
      bill: viewBill(item, CalendarDate.inArgentina(at)),
      balanceBefore: balance,
      balanceAfter: balance.minus(amount),
    },
  });
}

async function planAliasChange(
  { store, userId, own, at }: PlanInput,
  { alias }: Extract<OperationRequest, { kind: 'alias_change' }>,
): Promise<Result<OperationPlan, DomainError>> {
  const checked = await checkAliasChange(store, { userId, accountId: own.id, alias, at });
  if (!checked.ok) {
    return checked;
  }
  const { previous, next, changesLeft } = checked.value;
  // Only looks: the alias is taken when the change is confirmed.
  const owner = await store.accounts.findByAlias(next);
  const ownership = checkAliasOwnership(owner?.accountId ?? null, own.id);
  if (!ownership.ok) {
    return ownership;
  }
  return ok({
    capability: 'alias_change',
    subject: 'alias',
    targetAccountId: null,
    content: { kind: 'alias_change', currentAlias: previous, nextAlias: next },
    view: {
      kind: 'alias_change',
      currentAlias: previous,
      nextAlias: next,
      changesLeftThisYear: changesLeft - 1,
    },
  });
}

/** Checks every rule against the data of this moment and describes what would happen. */
export function planOperation(
  input: PlanInput,
  request: OperationRequest,
): Promise<Result<OperationPlan, DomainError>> {
  switch (request.kind) {
    case 'transfer':
      return planTransfer(input, request);
    case 'bill_payment':
      return planBillPayment(input, request);
    case 'alias_change':
      return planAliasChange(input, request);
  }
}

const amountOf = ({ amountMinor }: { readonly amountMinor: string }) =>
  Money.ofMinor(BigInt(amountMinor));

/** The request that would lead again to this content, if nothing changed since then. */
export function requestOf(content: OperationContent): Result<OperationRequest, DomainError> {
  switch (content.kind) {
    case 'transfer': {
      const note = TransferNote.parse(content.note);
      return note.ok
        ? ok({
            kind: 'transfer',
            toAccountId: content.toAccountId,
            amount: amountOf(content),
            note: note.value,
          })
        : note;
    }
    case 'bill_payment':
      return ok({ kind: 'bill_payment', billId: content.billId });
    case 'alias_change':
      return ok({ kind: 'alias_change', alias: content.nextAlias });
  }
}

/** The accounts that must not change while the operation is checked and done. */
export function accountsOf(content: OperationContent, ownId: string): readonly string[] {
  switch (content.kind) {
    case 'transfer':
      return [ownId, content.toAccountId];
    case 'bill_payment':
      return [ownId, content.billerAccountId];
    case 'alias_change':
      return [ownId];
  }
}

/** Does it, inside a transaction that is already open. Returns the number of the operation. */
export async function execute(
  deps: Pick<Dependencies, 'now' | 'newId'>,
  store: Store,
  actor: Actor,
  { intentId, content }: { readonly intentId: string; readonly content: OperationContent },
): Promise<Result<string, DomainError>> {
  const idempotencyKey = `intent:${intentId}`;
  switch (content.kind) {
    case 'transfer': {
      const note = TransferNote.parse(content.note);
      if (!note.ok) {
        return note;
      }
      const { toAccountId } = content;
      const request = { toAccountId, amount: amountOf(content), note: note.value, idempotencyKey };
      const sent = await transferIn(deps, store, actor, request);
      return sent.ok ? ok(sent.value.transactionId) : sent;
    }
    case 'bill_payment': {
      const { billId, billerAccountId } = content;
      const request = { billId, billerAccountId, amount: amountOf(content), idempotencyKey };
      const paid = await payBillIn(deps, store, actor, request);
      return paid.ok ? ok(paid.value.transactionId) : paid;
    }
    case 'alias_change': {
      const changed = await changeAliasIn(deps, store, actor, { alias: content.nextAlias });
      return changed.ok ? ok(intentId) : changed; // It moves no money: it has no transaction.
    }
  }
}
