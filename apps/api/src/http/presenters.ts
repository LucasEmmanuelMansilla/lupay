import type {
  AccountResponse,
  BillsResponse,
  ContactsResponse,
  MovementResponse,
} from '@lupay/contracts';
import type { Account, Movement } from '../application/ports.ts';
import type { UseCases } from '../application/use-cases.ts';

type Queries = UseCases['queries'];
type Output<Name extends keyof Queries> = Extract<
  Awaited<ReturnType<Queries[Name]>>,
  { ok: true }
>['value'];

const toIso = (instant: number) => new Date(instant).toISOString();

export function presentAccount(account: Account): AccountResponse {
  return {
    holderName: account.holderName,
    maskedTaxId: `•••• ${account.taxId.slice(-3)}`,
    entityName: account.entityName,
    accountType: account.accountType,
    accountNumber: account.accountNumber,
    alias: account.alias,
    identifier: account.identifier,
  };
}

export function presentMovement(movement: Movement): MovementResponse {
  return {
    id: movement.transactionId,
    kind: movement.kind,
    amount: movement.amount.toJSON(),
    note: movement.note,
    occurredAt: toIso(movement.occurredAt),
    counterparty: movement.counterparty,
  };
}

export function presentBills(bills: Output<'listBills'>): BillsResponse {
  return {
    bills: bills.map(({ bill: { details }, ...item }) => ({
      id: details.id,
      billerName: item.billerName,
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
