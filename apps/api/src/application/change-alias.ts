import {
  Alias,
  checkAliasChangeFrequency,
  checkAliasOwnership,
  checkCapability,
  err,
  ok,
  type DomainError,
  type Result,
} from '@lupay/domain';
import type { Actor, Dependencies } from './ports.ts';

/** Until M5 adds signed confirmations, no route may reach this use case. */
export const changeAlias =
  (deps: Dependencies) =>
  (
    actor: Actor,
    request: { readonly alias: string },
  ): Promise<Result<{ readonly alias: string }, DomainError>> =>
    deps.atomically(async (store) => {
      const parsed = Alias.parse(request.alias);
      if (!parsed.ok) {
        return parsed;
      }
      const next = parsed.value.value;
      const own = await store.accounts.ofUser(actor.userId);
      if (!own) {
        return err({ code: 'ACCOUNT_NOT_FOUND' });
      }
      await store.accounts.lock([own.id]);
      // Read again after locking: another change could have finished while waiting.
      const previous = (await store.accounts.byId(own.id))?.alias;
      if (!previous) {
        return err({ code: 'ACCOUNT_NOT_FOUND' });
      }

      const now = deps.now();
      const restrictions = await store.restrictions.ofUser(actor.userId);
      const capability = checkCapability(restrictions, 'alias_change', now);
      if (!capability.ok) {
        return capability;
      }
      if (previous === next) {
        return err({ code: 'ALIAS_UNCHANGED' });
      }
      const frequency = checkAliasChangeFrequency(await store.aliases.changesOf(own.id), now);
      if (!frequency.ok) {
        return frequency;
      }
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
    });
