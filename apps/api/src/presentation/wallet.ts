import type {
  AccountResponse,
  BillsResponse,
  ContactsResponse,
  IntentsResponse,
  LimitsResponse,
  MovementResponse,
  MovementsResponse,
  Operation,
  Picture,
} from '@lupay/contracts';
import type { AdminOperationView } from '../application/admin-operation.ts';
import type { BillView } from '../application/account-queries.ts';
import type { IntentState } from '../application/list-intents.ts';
import type { OperationView } from '../application/operation.ts';
import type { Account, Movement } from '../application/ports.ts';
import type { RecipientCandidate } from '../application/search-recipients.ts';
import type { UseCases } from '../application/use-cases.ts';

// Shared by the HTTP routes and the blocks of the agent: both show the same data.

type Queries = UseCases['queries'];
export type Output<Name extends keyof Queries> = Extract<
  Awaited<ReturnType<Queries[Name]>>,
  { ok: true }
>['value'];

const toIso = (instant: number) => new Date(instant).toISOString();

export const pictureOf = (brand: string | null): Picture =>
  brand ? { kind: 'brand', brand } : null;

export function presentAccount(account: Account): AccountResponse {
  return {
    holderName: account.holderName,
    maskedTaxId: `•••• ${account.taxId.slice(-3)}`,
    entityName: account.entityName,
    accountType: account.accountType,
    accountNumber: account.accountNumber,
    alias: account.alias,
    identifier: account.identifier,
    picture: pictureOf(account.brand),
  };
}

export function presentLimits(limits: Output<'getLimits'>): LimitsResponse {
  return {
    perTransfer: limits.perTransfer.toJSON(),
    daily: limits.daily.toJSON(),
    remainingToday: limits.remainingToday.toJSON(),
  };
}

export function presentMovement(movement: Movement): MovementResponse {
  const { counterparty } = movement;
  return {
    id: movement.transactionId,
    kind: movement.kind,
    amount: movement.amount.toJSON(),
    note: movement.note,
    occurredAt: toIso(movement.occurredAt),
    counterparty: counterparty && {
      holderName: counterparty.holderName,
      alias: counterparty.alias,
      identifier: counterparty.identifier,
      picture: pictureOf(counterparty.brand),
    },
  };
}

export function presentMovements(page: Output<'listMovements'>): MovementsResponse {
  return {
    movements: page.movements.map(presentMovement),
    next: page.next?.toString() ?? null,
  };
}

const presentBill = ({ bill: { details }, ...item }: BillView): BillsResponse['bills'][number] => ({
  id: details.id,
  billerName: item.billerName,
  picture: pictureOf(item.billerBrand),
  service: item.service,
  period: details.period,
  status: item.status,
  amount: item.amount.toJSON(),
  dueOn: details.dueOn.value,
  lateAmount: details.lateAmount.toJSON(),
  secondDueOn: details.secondDueOn.value,
});

export const presentBills = (bills: Output<'listBills'>): BillsResponse => ({
  bills: bills.map(presentBill),
});

export const presentRecipient = ({ account, isNew, hasRecentAlias }: RecipientCandidate) => ({
  ...presentAccount(account),
  accountId: account.id,
  isNew,
  hasRecentAlias,
});

export function presentOwnOperation(view: Exclude<OperationView, AdminOperationView>): Operation {
  if (view.kind === 'alias_change') {
    return view;
  }
  const money = {
    amount: view.amount.toJSON(),
    balanceBefore: view.balanceBefore.toJSON(),
    balanceAfter: view.balanceAfter.toJSON(),
  };
  return view.kind === 'transfer'
    ? { kind: view.kind, ...money, note: view.note, recipient: presentRecipient(view.recipient) }
    : { kind: view.kind, ...money, bill: presentBill(view.bill) };
}

export function presentContacts(contacts: Output<'listContacts'>): ContactsResponse {
  return {
    contacts: contacts.map((contact) => ({
      ...contact,
      lastTransferAt: toIso(contact.lastTransferAt),
    })),
  };
}

/** One that was never shown has nothing to say: there is no card for it. */
export const presentIntents = (states: readonly IntentState[]): IntentsResponse['intents'] =>
  states.flatMap(({ intentId, status }) => (status === 'drafted' ? [] : [{ intentId, status }]));
