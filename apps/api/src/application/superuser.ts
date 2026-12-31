import { err, ok, type DomainError, type Result } from '@lupay/domain';
import type { Account, Actor, Store } from './ports.ts';

/** The account of a person, as someone the superuser can act on. */
export type Target = Account & { readonly userId: string };

/**
 * Asked to the database every time, and never to the tool nor to the route that got here: a mistake
 * there must not be enough to act on someone else (INV-7).
 */
export async function checkSuperuser(
  store: Store,
  { userId }: Pick<Actor, 'userId'>,
): Promise<Result<void, DomainError>> {
  return (await store.users.roleOf(userId)) === 'superuser'
    ? ok(undefined)
    : err({ code: 'SUPERUSER_ONLY' });
}

/** Whoever the superuser names, if they may act on them: any person, but never themselves. */
export async function findTarget(
  store: Store,
  actor: Pick<Actor, 'userId'>,
  targetUserId: string,
): Promise<Result<Target, DomainError>> {
  const allowed = await checkSuperuser(store, actor);
  if (!allowed.ok) {
    return allowed;
  }
  const account = await store.accounts.ofUser(targetUserId);
  if (!account?.userId) {
    return err({ code: 'USER_NOT_FOUND' });
  }
  const { userId } = account;
  return userId === actor.userId ? err({ code: 'ACCOUNT_IS_OWN' }) : ok({ ...account, userId });
}
