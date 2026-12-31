import { ok } from '@lupay/domain';
import type { Dependencies, DomainEvent, Notification, Store } from './ports.ts';

/** Reads the current alias instead of carrying it in the event, so late events do no harm. */
async function onAliasChanged(
  { store, now }: Pick<Dependencies, 'store' | 'now'>,
  event: DomainEvent,
): Promise<Notification | null> {
  const account = await store.accounts.byId(event.accountId);
  await store.intents.supersedePendingTo(event.accountId, account?.alias ?? null);
  if (!account?.userId || !account.alias) {
    return null;
  }
  const change = { type: event.type, alias: account.alias };
  await store.conversations.addSystemMessage(account.userId, change, now());
  return { userId: account.userId, event: change };
}

/**
 * Processes the oldest pending event. The changes and the processed mark are saved together, so a
 * failure repeats the whole event. Open sessions are notified only after that.
 */
export const dispatchNextEvent =
  (
    deps: Dependencies,
    ports: {
      readonly notify: (notification: Notification) => void;
      readonly reportFailure: (event: DomainEvent, error: unknown) => void;
    },
  ) =>
  async (): Promise<boolean> => {
    const claimed: DomainEvent[] = [];
    try {
      const result = await deps.atomically(async (store: Store) => {
        const event = await store.outbox.claimNext(deps.now());
        if (!event) {
          return ok(null);
        }
        claimed.push(event);
        const notification = await onAliasChanged({ store, now: deps.now }, event);
        await store.outbox.markProcessed(event.id, deps.now());
        return ok(notification);
      });
      if (result.ok && result.value) {
        ports.notify(result.value);
      }
    } catch (error) {
      const [event] = claimed;
      if (!event) {
        throw error;
      }
      await deps.store.outbox.postpone(event.id, deps.now());
      ports.reportFailure(event, error);
    }
    return claimed.length > 0;
  };
