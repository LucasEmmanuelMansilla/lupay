import type {
  AccountResponse,
  BillsResponse,
  ContactsResponse,
  LimitsResponse,
  MovementResponse,
  MovementsResponse,
  Picture,
} from '@lupay/contracts';
import type { Account, Movement } from '../application/ports.ts';
import type { UseCases } from '../application/use-cases.ts';

// Shared by the HTTP routes and the blocks of the agent: both show the same data.

type Queries = UseCases['queries'];
export type Output<Name extends keyof Queries> = Extract<
  Awaited<ReturnType<Queries[Name]>>,
  { ok: true }
>['value'];

const toIso = (instant: number) => new Date(instant).toISOString();

const pictureOf = (brand: string | null): Picture => (brand ? { kind: 'brand', brand } : null);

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

export function presentBills(bills: Output<'listBills'>): BillsResponse {
  return {
    bills: bills.map(({ bill: { details }, ...item }) => ({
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
    })),
  };
}

export function presentContacts(contacts: Output<'listContacts'>): ContactsResponse {
  return {
    contacts: contacts.map((contact) => ({
      ...contact,
      lastTransferAt: toIso(contact.lastTransferAt),
    })),
  };
}
