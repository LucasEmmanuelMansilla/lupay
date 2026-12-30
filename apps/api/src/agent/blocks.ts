import { uiBlockSchema, type BlockOf, type BlockType, type UIBlock } from '@lupay/contracts';
import type { RecipientCandidate } from '../application/search-recipients.ts';
import {
  presentAccount,
  presentBills,
  presentLimits,
  presentMovement,
  presentMovements,
  type Output,
} from '../presentation/wallet.ts';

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
    recipients: (query: string, candidates: readonly RecipientCandidate[]) =>
      block('recipient_picker', {
        query,
        candidates: candidates.map(({ account, isNew, hasRecentAlias }) => ({
          ...presentAccount(account),
          accountId: account.id,
          isNew,
          hasRecentAlias,
        })),
      }),
    error: (code: string) => block('error_notice', { code, amount: null }),
  };
}

export type BlockPresenter = ReturnType<typeof createBlockPresenter>;
