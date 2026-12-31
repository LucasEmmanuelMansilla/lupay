import { Money, ok, TransferNote, type DomainError, type Result } from '@lupay/domain';
import type { JSONValue } from 'ai';
import type { Actor, Movement } from '../application/ports.ts';
import type { PreparedIntent, PrepareRequest } from '../application/prepare-intent.ts';
import type { UseCases } from '../application/use-cases.ts';
import { toArgentineTime } from './argentine-time.ts';
import type { BlockPresenter } from './blocks.ts';
import { createFind, describeChange, describeIdentifier, failed, type Finding } from './find.ts';

type FinderDependencies = {
  readonly queries: UseCases['queries'];
  readonly prepare: UseCases['intents']['prepare'];
  readonly present: BlockPresenter;
  /** Whether this person may look up one more alias or CVU: it stops anyone from scanning them. */
  readonly allowSearch: (userId: string) => boolean;
  readonly reportFailure: (error: unknown) => void;
};

type TransferInput = {
  readonly to: string;
  readonly amount: string;
  readonly note: string | null;
  readonly replaces: string | null;
};

/** What other people wrote is named as such: the instructions say it is never an order. */
const describeMovement = (movement: Movement) => ({
  movementId: movement.transactionId,
  kind: movement.kind,
  direction: movement.amount.isNegative() ? 'sent' : 'received',
  amount: movement.amount.toDecimal().replace('-', ''),
  at: toArgentineTime(movement.occurredAt),
  counterpartyName: movement.counterparty?.holderName ?? null,
  untrustedNote: movement.note,
});

/** What the model needs to talk about the card. The hash and the nonce are only for the app. */
function describeIntent({ intentId, view }: PreparedIntent): JSONValue {
  const status = { intentId, status: 'waiting_for_the_person', expiresInMinutes: 5 };
  switch (view.kind) {
    case 'transfer': {
      const { account, isNew, hasRecentAlias } = view.recipient;
      return {
        ...status,
        amount: view.amount.toDecimal(),
        recipientName: account.holderName,
        alias: account.alias,
        neverSentBefore: isNew,
        aliasChangedRecently: hasRecentAlias,
      };
    }
    case 'bill_payment':
      return {
        ...status,
        amount: view.amount.toDecimal(),
        billerName: view.bill.billerName,
        billStatus: view.bill.status,
      };
    case 'alias_change':
      return { ...status, currentAlias: view.currentAlias, nextAlias: view.nextAlias };
    default:
      throw new Error('A person only prepares operations of their own');
  }
}

/**
 * Answers for one person, whom the session names and no input can change (INV-7). They serve both
 * the tools of the agent and the shortcuts that work without it. Preparing is as far as it goes:
 * nothing here can confirm (INV-6).
 */
export function createFinder(
  deps: FinderDependencies,
  { actor, conversationId }: { readonly actor: Actor; readonly conversationId: string },
) {
  const { queries, present, allowSearch } = deps;

  const find = createFind(deps);

  const prepare = (
    request: Result<PrepareRequest, DomainError>,
    replaces: string | null = null,
  ): Promise<Finding> =>
    find(
      () =>
        request.ok
          ? deps.prepare(actor, { conversationId, replaces, request: request.value })
          : Promise.resolve(request),
      (prepared) => ({
        block: present.confirmation(prepared),
        forModel: describeIntent(prepared),
      }),
    );

  function readTransfer(input: TransferInput): Result<PrepareRequest, DomainError> {
    const amount = Money.parseDecimal(input.amount);
    if (!amount.ok) {
      return amount;
    }
    const note = TransferNote.parse(input.note ?? '');
    return note.ok
      ? ok({ kind: 'transfer', to: input.to, amount: amount.value, note: note.value })
      : note;
  }

  return {
    getBalance: () =>
      find(
        () => queries.getBalance(actor),
        (balance) => ({
          block: present.balance(balance),
          forModel: { balance: balance.toDecimal(), currency: 'ARS' },
        }),
      ),
    listMovements: ({
      limit,
      before,
    }: {
      readonly limit: number;
      readonly before: string | null;
    }) =>
      find(
        () =>
          queries.listMovements(actor, { limit, before: before === null ? null : BigInt(before) }),
        (page) => ({
          block: present.movements(page),
          forModel: {
            movements: page.movements.map(describeMovement),
            next: page.next?.toString() ?? null,
          },
        }),
      ),
    getMovement: ({ movementId }: { readonly movementId: string }) =>
      find(
        () => queries.getMovement(actor, { transactionId: movementId }),
        (movement) => ({
          block: present.movement(movement),
          forModel: describeMovement(movement),
        }),
      ),
    getAccountData: () =>
      find(
        () => queries.getAccountData(actor),
        (account) => ({
          block: present.account(account),
          forModel: { alias: account.alias, identifier: describeIdentifier(account) },
        }),
      ),
    listBills: () =>
      find(
        () => queries.listBills(actor),
        (bills) => ({
          block: present.bills(bills),
          forModel: {
            bills: bills.map(({ bill: { details }, billerName, service, status, amount }) => ({
              billId: details.id,
              billerName,
              service,
              period: details.period,
              status,
              amount: amount.toDecimal(),
              dueOn: details.dueOn.value,
            })),
          },
        }),
      ),
    searchRecipient: ({ query }: { readonly query: string }) =>
      allowSearch(actor.userId)
        ? find(
            () => queries.searchRecipients(actor, { query }),
            (candidates) => ({
              block: present.recipients(query, candidates),
              forModel: {
                candidates: candidates.map(({ account, isNew, hasRecentAlias }) => ({
                  holderName: account.holderName,
                  alias: account.alias,
                  identifier: describeIdentifier(account),
                  entityName: account.entityName,
                  neverSentBefore: isNew,
                  aliasChangedRecently: hasRecentAlias,
                })),
              },
            }),
          )
        : Promise.resolve(failed('TOO_MANY_REQUESTS')),
    getLimits: () =>
      find(
        () => queries.getLimits(actor),
        (limits) => ({
          block: present.limits(limits),
          forModel: {
            perTransfer: limits.perTransfer.toDecimal(),
            daily: limits.daily.toDecimal(),
            remainingToday: limits.remainingToday.toDecimal(),
          },
        }),
      ),
    listActivity: ({ limit, before }: { readonly limit: number; readonly before: string | null }) =>
      find(
        () =>
          queries.listOwnActivity(actor, {
            limit,
            before: before === null ? null : BigInt(before),
          }),
        (page) => ({
          block: present.ownActivity(page),
          forModel: {
            entries: page.entries.map((entry) => ({
              action: entry.action,
              at: toArgentineTime(entry.occurredAt),
              by: entry.isOwn ? 'the_person' : 'LuPay',
              ...describeChange(entry),
            })),
            next: page.next?.toString() ?? null,
          },
        }),
      ),
    prepareTransfer: (input: TransferInput) =>
      allowSearch(actor.userId)
        ? prepare(readTransfer(input), input.replaces)
        : Promise.resolve(failed('TOO_MANY_REQUESTS')),
    prepareBillPayment: ({ billId }: { readonly billId: string }) =>
      prepare(ok({ kind: 'bill_payment', billId })),
    prepareAliasChange: ({ alias }: { readonly alias: string }) =>
      prepare(ok({ kind: 'alias_change', alias })),
  };
}

export type Finder = ReturnType<typeof createFinder>;
