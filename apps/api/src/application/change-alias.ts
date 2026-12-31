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

/** The rules that do not depend on who had the alias before. */
export async function checkAliasChange(
  store: Store,
  request: {
    readonly userId: string;
    readonly accountId: string;
    readonly alias: string;
    readonly at: Instant;
  },
): Promise<
  Result<
    { readonly previous: string; readonly next: string; readonly changesLeft: number },
    DomainError
  >
> {
  const { userId, accountId, at } = request;
  const parsed = Alias.parse(request.alias);
  if (!parsed.ok) {
    return parsed;
  }
  const next = parsed.value.value;
  const previous = (await store.accounts.byId(accountId))?.alias;
  if (!previous) {
    return err({ code: 'ACCOUNT_NOT_FOUND' });
  }
  const restrictions = await store.restrictions.ofUser(userId);
  const capability = checkCapability(restrictions, 'alias_change', at);
  if (!capability.ok) {
    return capability;
  }
  if (previous === next) {
    return err({ code: 'ALIAS_UNCHANGED' });
  }
  const changes = await store.aliases.changesOf(accountId);
  const frequency = checkAliasChangeFrequency(changes, at);
  return frequency.ok
    ? ok({ previous, next, changesLeft: remainingAliasChanges(changes, at) })
    : frequency;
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
  const now = deps.now();
  // After locking: another change could have finished while waiting.
  const checked = await checkAliasChange(store, {
    userId: actor.userId,
    accountId: own.id,
    alias: request.alias,
    at: now,
  });
  if (!checked.ok) {
    return checked;
  }
  const { previous, next } = checked.value;
  const ownership = checkAliasOwnership(await store.aliases.reserve(next, own.id), own.id);
  if (!ownership.ok) {
    return ownership;
  }

  // Value, history, event and audit are written together or not at all (INV-11).
  await store.aliases.replace({
    accountId: own.id,
    previous,
    next,
    changedBy: actor.userId,
    changedAt: now,
  });
  await store.outbox.append({ type: 'alias_changed', accountId: own.id }, now);
  await store.audit.append({
    occurredAt: now,
    actorUserId: actor.userId,
    channel: actor.channel,
    action: 'alias_change',
    accountId: own.id,
    previousValue: { alias: previous },
    newValue: { alias: next },
  });
  return ok({ alias: next });
}

/** On its own, for the tests. People only get here through a confirmed intent. */
export const changeAlias =
  (deps: Dependencies) =>
  (
    actor: Actor,
    request: { readonly alias: string },
  ): Promise<Result<{ readonly alias: string }, DomainError>> =>
    deps.atomically((store) => changeAliasIn(deps, store, actor, request));
