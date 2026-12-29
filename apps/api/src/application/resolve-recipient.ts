import {
  Alias,
  err,
  isRecentAlias,
  ok,
  parseAccountIdentifier,
  type DomainError,
  type Result,
} from '@lupay/domain';
import type { Account, Actor, Dependencies, Store } from './ports.ts';

type Recipient = {
  readonly account: Account;
  readonly isOwn: boolean;
  readonly hasRecentAlias: boolean;
};

async function findAccountId(store: Store, text: string): Promise<Result<string, DomainError>> {
  const identifier = parseAccountIdentifier(text);
  if (identifier.ok) {
    const found = await store.accounts.findByIdentifier(identifier.value.value);
    if (found && !found.isActive) {
      return err({ code: 'IDENTIFIER_RETIRED' });
    }
    return found ? ok(found.accountId) : err({ code: 'RECIPIENT_NOT_FOUND' });
  }
  const alias = Alias.parse(text);
  const found = alias.ok ? await store.accounts.findByAlias(alias.value.value) : null;
  if (found && !found.isActive) {
    return err({ code: 'ALIAS_NOT_ACTIVE' }); // Never says which one replaced it.
  }
  return found ? ok(found.accountId) : err({ code: 'RECIPIENT_NOT_FOUND' });
}

/** Shows who an alias, CVU or CBU belongs to before sending money. */
export const resolveRecipient =
  (deps: Dependencies) =>
  async (
    actor: Actor,
    request: { readonly aliasOrIdentifier: string },
  ): Promise<Result<Recipient, DomainError>> => {
    const accountId = await findAccountId(deps.store, request.aliasOrIdentifier.trim());
    if (!accountId.ok) {
      return accountId;
    }
    const account = await deps.store.accounts.byId(accountId.value);
    if (!account || (account.kind !== 'user' && account.kind !== 'external')) {
      return err({ code: 'RECIPIENT_NOT_FOUND' });
    }
    return ok({
      account,
      isOwn: account.userId === actor.userId,
      hasRecentAlias: isRecentAlias(account.aliasChangedAt, deps.now()),
    });
  };
