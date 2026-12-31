import { err, isRecentAlias, ok, type DomainError, type Result } from '@lupay/domain';
import type { Account, Actor, Dependencies } from './ports.ts';
import { resolveRecipient } from './resolve-recipient.ts';

export type RecipientCandidate = {
  readonly account: Account;
  /** Nothing was ever sent to this account. */
  readonly isNew: boolean;
  readonly hasRecentAlias: boolean;
};

/** In lowercase and without accents. */
export const wordsOf = (text: string): readonly string[] =>
  text
    .normalize('NFD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '');

/** "juli ferr" finds "Julieta Ferreyra". */
function isNamed(holderName: string, query: string): boolean {
  const names = wordsOf(holderName);
  const words = wordsOf(query);
  return words.length > 0 && words.every((word) => names.some((name) => name.startsWith(word)));
}

/**
 * By name, only among the people this person already sent money to: nobody can list who else uses
 * LuPay. By alias, CVU or CBU, anyone, as long as it is exact.
 */
export const searchRecipients = (deps: Dependencies) => {
  const resolve = resolveRecipient(deps);
  return async (
    actor: Actor,
    { query }: { readonly query: string },
  ): Promise<Result<readonly RecipientCandidate[], DomainError>> => {
    const own = await deps.store.accounts.ofUser(actor.userId);
    if (!own) {
      return err({ code: 'ACCOUNT_NOT_FOUND' });
    }
    const contacts = (await deps.store.contacts.ofAccount(own.id)).map(({ account }) => account);
    const found = contacts.filter(({ holderName }) => isNamed(holderName, query));
    const exact = await resolve(actor, { aliasOrIdentifier: query });
    if (exact.ok && exact.value.isOwn && found.length === 0) {
      return err({ code: 'ACCOUNT_IS_OWN' });
    }
    // An address that stopped working says so, unless the text was the name of someone known.
    if (!exact.ok && exact.error.code !== 'RECIPIENT_NOT_FOUND' && found.length === 0) {
      return exact;
    }
    const byAddress = exact.ok && !exact.value.isOwn ? [exact.value.account] : [];
    const accounts = new Map([...byAddress, ...found].map((account) => [account.id, account]));
    return ok(
      [...accounts.values()].map((account) => ({
        account,
        isNew: !contacts.some(({ id }) => id === account.id),
        hasRecentAlias: isRecentAlias(account.aliasChangedAt, deps.now()),
      })),
    );
  };
};
