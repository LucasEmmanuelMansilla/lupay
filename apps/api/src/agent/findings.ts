import type { UIBlock } from '@lupay/contracts';
import type { DomainError, Result } from '@lupay/domain';
import type { JSONValue } from 'ai';
import type { Account, Actor, Movement } from '../application/ports.ts';
import type { UseCases } from '../application/use-cases.ts';
import type { BlockPresenter } from './blocks.ts';

/** What was found: the block goes to the app and the rest, the minimum, to the model. */
export type Finding = { readonly block: UIBlock | null; readonly forModel: JSONValue };

export type FinderDependencies = {
  readonly queries: UseCases['queries'];
  readonly present: BlockPresenter;
  /** Whether this person may look up one more alias or CVU: it stops anyone from scanning them. */
  readonly allowSearch: (userId: string) => boolean;
  readonly reportFailure: (error: unknown) => void;
};

const ARGENTINA_OFFSET_MS = -3 * 60 * 60 * 1000;

/** "2026-12-28 18:40", as a clock in Argentina shows it. */
const toArgentineTime = (instant: number) =>
  new Date(instant + ARGENTINA_OFFSET_MS).toISOString().slice(0, 16).replace('T', ' ');

const describeIdentifier = ({ identifier }: Account) =>
  identifier && { kind: identifier.kind, masked: `•••• ${identifier.value.slice(-4)}` };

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

const failed = (code: string): Finding => ({ block: null, forModel: { error: code } });

/**
 * Answers for one person, whom the session names and no input can change (INV-7). They serve both
 * the tools of the agent and the shortcuts that work without it.
 */
export function createFinder(deps: FinderDependencies, actor: Actor) {
  const { queries, present, allowSearch } = deps;

  async function find<T>(
    ask: () => Promise<Result<T, DomainError>>,
    describe: (value: T) => Finding,
  ): Promise<Finding> {
    try {
      const result = await ask();
      return result.ok ? describe(result.value) : failed(result.error.code);
    } catch (error) {
      // The text of an unexpected failure may carry data: the model only learns that it failed.
      deps.reportFailure(error);
      return failed('INTERNAL_ERROR');
    }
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
                  accountId: account.id,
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
  };
}

export type Finder = ReturnType<typeof createFinder>;
export type ToolName = keyof Finder;
