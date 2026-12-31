import {
  CalendarDate,
  err,
  isRecentAlias,
  ok,
  remainingDailyLimit,
  TRANSFER_LIMITS,
  type Bill,
  type DomainError,
  type Instant,
  type Money,
  type Result,
} from '@lupay/domain';
import type { Account, AccountBill, Actor, Dependencies, Movement } from './ports.ts';

type Query<Input extends readonly unknown[], Output> = (
  deps: Dependencies,
) => (actor: Actor, ...input: Input) => Promise<Result<Output, DomainError>>;

/** Every query starts from the account of the session: there is no way to ask for another one. */
function ownAccountQuery<Input extends readonly unknown[], Output>(
  read: (
    deps: Dependencies,
    account: Account,
    ...input: Input
  ) => Promise<Result<Output, DomainError>>,
): Query<Input, Output> {
  return (deps) =>
    async (actor, ...input) => {
      const account = await deps.store.accounts.ofUser(actor.userId);
      return account ? read(deps, account, ...input) : err({ code: 'ACCOUNT_NOT_FOUND' });
    };
}

export const getBalance = ownAccountQuery<[], Money>(async ({ store }, account) =>
  ok(await store.ledger.balanceOf(account.id)),
);

export const getAccountData = ownAccountQuery<[], Account>((_deps, account) =>
  Promise.resolve(ok(account)),
);

export const getLimits = ownAccountQuery<
  [],
  { readonly perTransfer: Money; readonly daily: Money; readonly remainingToday: Money }
>(async ({ store, now }, account) => {
  const today = CalendarDate.inArgentina(now());
  const sentToday = await store.ledger.transferredOn(account.id, today);
  return ok({ ...TRANSFER_LIMITS, remainingToday: remainingDailyLimit(sentToday) });
});

export const listMovements = ownAccountQuery<
  [{ readonly before: bigint | null; readonly limit: number }],
  { readonly movements: readonly Movement[]; readonly next: bigint | null }
>(async ({ store }, account, { before, limit }) => {
  // One extra row tells whether there is another page.
  const rows = await store.ledger.movements(account.id, { before, limit: limit + 1 });
  const movements = rows.slice(0, limit);
  return ok({ movements, next: rows.length > limit ? (movements.at(-1)?.cursor ?? null) : null });
});

export const getMovement = ownAccountQuery<[{ readonly transactionId: string }], Movement>(
  async ({ store }, account, { transactionId }) => {
    const movement = await store.ledger.movement(account.id, transactionId);
    // Same answer whether it does not exist or belongs to someone else.
    return movement ? ok(movement) : err({ code: 'MOVEMENT_NOT_FOUND' });
  },
);

export type BillView = AccountBill & {
  readonly status: ReturnType<Bill['statusOn']>;
  /** What was paid, or what would be paid today. */
  readonly amount: Money;
};

export function viewBill(item: AccountBill, today: CalendarDate): BillView {
  const due = item.bill.amountDueOn(today);
  return {
    ...item,
    status: item.bill.statusOn(today),
    amount: due.ok ? due.value : (item.bill.payment?.amount ?? item.bill.details.amount),
  };
}

export const listBills = ownAccountQuery<[], readonly BillView[]>(
  async ({ store, now }, account) => {
    const today = CalendarDate.inArgentina(now());
    const bills = await store.bills.ofAccount(account.id);
    return ok(bills.map((item) => viewBill(item, today)));
  },
);

type ContactView = {
  readonly accountId: string;
  readonly holderName: string;
  readonly alias: string;
  readonly hasChangedAlias: boolean;
  readonly hasRecentAlias: boolean;
  readonly lastTransferAt: Instant;
};

/** Most frequent first. Contacts point to the account, so they survive a change of alias. */
export const listContacts = ownAccountQuery<[], readonly ContactView[]>(
  async ({ store, now }, account) => {
    const contacts = await store.contacts.ofAccount(account.id);
    return ok(
      contacts.map(({ account: contact, knownAlias, lastTransferAt }) => ({
        accountId: contact.id,
        holderName: contact.holderName,
        alias: contact.alias ?? knownAlias,
        hasChangedAlias: contact.alias !== knownAlias,
        hasRecentAlias: isRecentAlias(contact.aliasChangedAt, now()),
        lastTransferAt,
      })),
    );
  },
);
