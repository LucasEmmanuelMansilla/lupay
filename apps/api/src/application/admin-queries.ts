import {
  Alias,
  ok,
  parseAccountIdentifier,
  type DomainError,
  type Money,
  type Restriction,
  type Result,
} from '@lupay/domain';
import type { Account, Actor, AuditEntry, Dependencies, Movement, Store } from './ports.ts';
import { wordsOf } from './search-recipients.ts';
import { checkSuperuser, findTarget, type Target } from './superuser.ts';

type Page<Cursor> = { readonly before: Cursor | null; readonly limit: number };

/** The number of rows asked for is one more than the ones shown: it tells whether there are more. */
function cut<Row>(rows: readonly Row[], limit: number) {
  const shown = rows.slice(0, limit);
  return { shown, last: rows.length > limit ? shown.at(-1) : undefined };
}

async function activeRestrictions(
  { store, now }: Pick<Dependencies, 'store' | 'now'>,
  userId: string,
): Promise<readonly Restriction[]> {
  const restrictions = await store.restrictions.ofUser(userId);
  return restrictions.filter((restriction) => restriction.statusAt(now()) === 'active');
}

/** Also by an alias, CVU or CBU they no longer use: whoever complains may only know the old one. */
async function findExact(store: Store, query: string): Promise<Account | null> {
  const identifier = parseAccountIdentifier(query);
  const alias = Alias.parse(query);
  const found =
    (identifier.ok && (await store.accounts.findByIdentifier(identifier.value.value))) ||
    (alias.ok && (await store.accounts.findByAlias(alias.value.value)));
  const account = found
    ? await store.accounts.byId(found.accountId)
    : await store.accounts.ofUser(query);
  return account?.kind === 'user' ? account : null;
}

export type PersonSummary = { readonly account: Account; readonly isRestricted: boolean };

export const searchPeople =
  (deps: Dependencies) =>
  async (
    actor: Actor,
    request: { readonly query: string | null } & Page<string>,
  ): Promise<
    Result<{ readonly people: readonly PersonSummary[]; readonly next: string | null }, DomainError>
  > => {
    const { store } = deps;
    const allowed = await checkSuperuser(store, actor);
    if (!allowed.ok) {
      return allowed;
    }
    const { query, before, limit } = request;
    const words = wordsOf(query ?? '');
    const named =
      query === null || words.length > 0
        ? await store.accounts.people({ words, after: before, limit: limit + 1 })
        : [];
    const { shown, last } = cut(named, limit);
    const exact = query === null || before !== null ? null : await findExact(store, query.trim());
    const accounts = new Map(
      [...(exact ? [exact] : []), ...shown].map((account) => [account.id, account]),
    );
    const people = await Promise.all(
      [...accounts.values()].map(async (account) => ({
        account,
        isRestricted:
          account.userId !== null && (await activeRestrictions(deps, account.userId)).length > 0,
      })),
    );
    return ok({ people, next: last?.userId ?? null });
  };

export type PersonDetail = {
  readonly account: Target;
  readonly balance: Money;
  /** Only the ones in force. */
  readonly restrictions: readonly Restriction[];
};

export const getPerson =
  (deps: Dependencies) =>
  async (
    actor: Actor,
    { targetUserId }: { readonly targetUserId: string },
  ): Promise<Result<PersonDetail, DomainError>> => {
    const target = await findTarget(deps.store, actor, targetUserId);
    if (!target.ok) {
      return target;
    }
    const account = target.value;
    return ok({
      account,
      balance: await deps.store.ledger.balanceOf(account.id),
      restrictions: await activeRestrictions(deps, account.userId),
    });
  };

export type PersonMovements = {
  readonly account: Account;
  readonly movements: readonly Movement[];
  readonly next: bigint | null;
};

export const listPersonMovements =
  ({ store }: Dependencies) =>
  async (
    actor: Actor,
    { targetUserId, before, limit }: { readonly targetUserId: string } & Page<bigint>,
  ): Promise<Result<PersonMovements, DomainError>> => {
    const target = await findTarget(store, actor, targetUserId);
    if (!target.ok) {
      return target;
    }
    const account = target.value;
    const rows = await store.ledger.movements(account.id, { before, limit: limit + 1 });
    const { shown, last } = cut(rows, limit);
    return ok({ account, movements: shown, next: last?.cursor ?? null });
  };

export type Activity = {
  /** Null when it is the one of everyone. */
  readonly userId: string | null;
  readonly entries: readonly AuditEntry[];
  readonly next: bigint | null;
};

/** The audit, as it was written. Nobody can change it, not even from here (INV-12). */
export const listActivity =
  ({ store }: Dependencies) =>
  async (
    actor: Actor,
    { targetUserId, before, limit }: { readonly targetUserId: string | null } & Page<bigint>,
  ): Promise<Result<Activity, DomainError>> => {
    const target =
      targetUserId === null
        ? await checkSuperuser(store, actor)
        : await findTarget(store, actor, targetUserId);
    if (!target.ok) {
      return target;
    }
    const accountId = target.value?.id ?? null;
    const { shown, last } = cut(
      await store.audit.list({ accountId, before, limit: limit + 1 }),
      limit,
    );
    return ok({ userId: targetUserId, entries: shown, next: last?.id ?? null });
  };
