import {
  Alias,
  checkAliasChangeFrequency,
  checkAliasOwnership,
  checkCapability,
  err,
  ok,
  remainingAliasChanges,
  type DomainError,
  type Instant,
  type Result,
} from '@lupay/domain';
import type { Actor, Dependencies, Store } from './ports.ts';

type NewAlias = { readonly previous: string; readonly next: string };

/** The rules for everyone, also for the superuser. */
export async function checkNewAlias(
  store: Store,
  request: { readonly accountId: string; readonly alias: string },
): Promise<Result<NewAlias, DomainError>> {
  const parsed = Alias.parse(request.alias);
  if (!parsed.ok) {
    return parsed;
  }
  const next = parsed.value.value;
  const previous = (await store.accounts.byId(request.accountId))?.alias;
  if (!previous) {
    return err({ code: 'ACCOUNT_NOT_FOUND' });
  }
  return previous === next ? err({ code: 'ALIAS_UNCHANGED' }) : ok({ previous, next });
}

/** The rules for a person who changes their own. They do not say who had the alias before. */
export async function checkAliasChange(
  store: Store,
  request: {
    readonly userId: string;
    readonly accountId: string;
    readonly alias: string;
    readonly at: Instant;
  },
): Promise<Result<NewAlias & { readonly changesLeft: number }, DomainError>> {
  const { userId, accountId, at } = request;
  const restrictions = await store.restrictions.ofUser(userId);
  const capability = checkCapability(restrictions, 'alias_change', at);
  if (!capability.ok) {
    return capability;
  }
  const checked = await checkNewAlias(store, request);
  if (!checked.ok) {
    return checked;
  }
  const changes = await store.aliases.changesBy(accountId, userId);
  const frequency = checkAliasChangeFrequency(changes, at);
  return frequency.ok
    ? ok({ ...checked.value, changesLeft: remainingAliasChanges(changes, at) })
    : frequency;
}

/** Value, history, event and audit are written together or not at all (INV-11). */
export async function replaceAliasIn(
  store: Store,
  actor: Actor,
  change: NewAlias & {
    readonly accountId: string;
    readonly at: Instant;
    /** Only the superuser gives one. */
    readonly reason: string | null;
  },
): Promise<Result<{ readonly alias: string }, DomainError>> {
  const { accountId, previous, next, at, reason } = change;
  const ownership = checkAliasOwnership(await store.aliases.reserve(next, accountId), accountId);
  if (!ownership.ok) {
    return ownership;
  }
  const { userId, channel } = actor;
  await store.aliases.replace({ accountId, previous, next, changedBy: userId, changedAt: at });
  await store.outbox.append(
    { type: 'alias_changed', accountId, causedBy: userId, subjectId: null },
    at,
  );
  await store.audit.append({
    occurredAt: at,
    actorUserId: userId,
    channel,
    action: 'alias_change',
    accountId,
    previousValue: { alias: previous },
    newValue: { alias: next, ...(reason !== null && { reason }) },
  });
  return ok({ alias: next });
}

/** Changes it inside a transaction that is already open. */
export async function changeAliasIn(
  deps: Pick<Dependencies, 'now'>,
  store: Store,
  actor: Actor,
  request: { readonly alias: string },
): Promise<Result<{ readonly alias: string }, DomainError>> {
  const own = await store.accounts.ofUser(actor.userId);
  if (!own) {
    return err({ code: 'ACCOUNT_NOT_FOUND' });
  }
  await store.accounts.lock([own.id]);
  const at = deps.now();
  // After locking: another change could have finished while waiting.
  const checked = await checkAliasChange(store, {
    userId: actor.userId,
    accountId: own.id,
    alias: request.alias,
    at,
  });
  return checked.ok
    ? replaceAliasIn(store, actor, { ...checked.value, accountId: own.id, at, reason: null })
    : checked;
}

/** On its own, for the tests. People only get here through a confirmed intent. */
export const changeAlias =
  (deps: Dependencies) =>
  (
    actor: Actor,
    request: { readonly alias: string },
  ): Promise<Result<{ readonly alias: string }, DomainError>> =>
    deps.atomically((store) => changeAliasIn(deps, store, actor, request));
