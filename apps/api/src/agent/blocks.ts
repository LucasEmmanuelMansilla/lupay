import { uiBlockSchema, type BlockOf, type BlockType, type UIBlock } from '@lupay/contracts';
import type { DomainError } from '@lupay/domain';
import type { UseCases } from '../application/use-cases.ts';
import type { AccountNews } from '../application/ports.ts';
import type { Outcome } from '../application/confirm-intent.ts';
import type { PreparedIntent } from '../application/prepare-intent.ts';
import type { RecipientCandidate } from '../application/search-recipients.ts';
import {
  presentAccount,
  presentBills,
  presentLimits,
  presentMovement,
  presentMovements,
  presentOwnOperation,
  presentRecipient,
  type Output,
} from '../presentation/wallet.ts';
import {
  presentActivity,
  presentAdminOperation,
  presentOwnActivity,
  presentPeople,
  presentPersonDetail,
  presentPersonMovements,
} from '../presentation/admin.ts';
import type { OperationView } from '../application/operation.ts';

type AdminQueries = UseCases['adminQueries'];
type AdminOutput<Name extends keyof AdminQueries> = Extract<
  Awaited<ReturnType<AdminQueries[Name]>>,
  { ok: true }
>['value'];

const presentOperation = (view: OperationView) =>
  'target' in view ? presentAdminOperation(view) : presentOwnOperation(view);

/** Turns the answer of a use case into a block: everything the app shows, and nothing else. */
export function createBlockPresenter(deps: {
  readonly newId: () => string;
  readonly now: () => number;
}) {
  const block = <Type extends BlockType>(type: Type, data: BlockOf<Type>['data']): UIBlock =>
    // Checked on the way out: a wrong block fails here and not on the phone.
    uiBlockSchema.parse({
      schemaVersion: 1,
      id: deps.newId(),
      type,
      asOf: new Date(deps.now()).toISOString(),
      data,
    });
  return {
    balance: (balance: Output<'getBalance'>) => block('balance', { balance: balance.toJSON() }),
    movements: (page: Output<'listMovements'>) => block('movement_list', presentMovements(page)),
    movement: (movement: Output<'getMovement'>) =>
      block('movement_detail', { movement: presentMovement(movement) }),
    account: (account: Output<'getAccountData'>) => block('account_data', presentAccount(account)),
    bills: (bills: Output<'listBills'>) => block('bill_list', presentBills(bills)),
    limits: (limits: Output<'getLimits'>) => block('limits', presentLimits(limits)),
    ownActivity: (page: Output<'listOwnActivity'>) =>
      block('activity_list', presentOwnActivity(page)),
    recipients: (query: string, candidates: readonly RecipientCandidate[]) =>
      block('recipient_picker', {
        query,
        candidates: candidates.map(presentRecipient),
      }),
    confirmation: ({ view, expiresAt, ...confirmation }: PreparedIntent) =>
      block('intent_confirmation', {
        ...confirmation,
        status: 'awaiting_confirmation',
        expiresAt: new Date(expiresAt).toISOString(),
        operation: presentOperation(view),
      }),
    receipt: ({ operationId, occurredAt, view }: Extract<Outcome, { status: 'settled' }>) =>
      block('receipt', {
        transactionId: operationId,
        occurredAt: new Date(occurredAt).toISOString(),
        operation: presentOperation(view),
      }),
    people: (query: string | null, page: AdminOutput<'searchPeople'>) =>
      block('admin_user_list', presentPeople(query, page)),
    person: (person: AdminOutput<'getPerson'>) => block('admin_user', presentPersonDetail(person)),
    personMovements: (page: AdminOutput<'listPersonMovements'>) =>
      block('admin_movement_list', presentPersonMovements(page)),
    activity: (page: AdminOutput<'listActivity'>) => block('admin_activity', presentActivity(page)),
    /** For the affected person, when LuPay changed something of their account. */
    notice: (news: AccountNews) => {
      switch (news.type) {
        case 'alias_changed':
          return block('account_notice', { kind: 'alias_change', alias: news.alias });
        case 'identifier_changed':
          return block('account_notice', {
            kind: 'identifier_change',
            identifier: news.identifier,
          });
        case 'balance_adjusted':
          return block('account_notice', {
            kind: 'balance_adjustment',
            amount: news.amount.toJSON(),
          });
        case 'restriction_added':
          return block('restriction_notice', {
            scope: news.scope,
            expiresAt: news.expiresAt === null ? null : new Date(news.expiresAt).toISOString(),
          });
        case 'restriction_lifted':
          return block('account_notice', { kind: 'restriction_lift', scope: news.scope });
      }
    },
    error: (code: string) => block('error_notice', { code, amount: null }),
    /** Why something cannot be done, with what the person needs to know about it. */
    problem: (error: DomainError) => {
      switch (error.code) {
        case 'CAPABILITY_BLOCKED':
          return block('restriction_notice', {
            scope: error.scope,
            expiresAt: error.expiresAt === null ? null : new Date(error.expiresAt).toISOString(),
          });
        case 'INSUFFICIENT_FUNDS':
          return block('error_notice', { code: error.code, amount: error.missing.toJSON() });
        case 'TRANSFER_LIMIT_EXCEEDED':
          return block('error_notice', { code: error.code, amount: error.available.toJSON() });
        default:
          return block('error_notice', { code: error.code, amount: null });
      }
    },
  };
}

export type BlockPresenter = ReturnType<typeof createBlockPresenter>;
