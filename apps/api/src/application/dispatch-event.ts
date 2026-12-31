import { ok } from '@lupay/domain';
import type {
  Account,
  AccountNews,
  Dependencies,
  DomainEvent,
  Notification,
  Store,
} from './ports.ts';

/**
 * Reads how things are now instead of carrying it in the event, so late events do no harm. Null when
 * there is nothing left to tell.
 */
async function readNews(
  { store, now }: Pick<Dependencies, 'store' | 'now'>,
  { type, subjectId }: DomainEvent,
  account: Account & { readonly userId: string },
): Promise<AccountNews | null> {
  switch (type) {
    case 'alias_changed':
      return account.alias ? { type, alias: account.alias } : null;
    case 'identifier_changed':
      return account.identifier && { type, identifier: account.identifier };
    case 'balance_adjusted': {
      const movement = await store.ledger.movement(account.id, subjectId ?? '');
      return movement && { type, amount: movement.amount };
    }
    case 'restriction_added':
    case 'restriction_lifted': {
      const restrictions = await store.restrictions.ofUser(account.userId);
      const found = restrictions.find(({ details }) => details.id === subjectId);
      if (!found) {
        return null;
      }
      const { scope, expiresAt } = found.details;
      if (type === 'restriction_lifted') {
        return { type, scope };
      }
      return found.statusAt(now()) === 'active' ? { type, scope, expiresAt } : null;
    }
  }
}

async function onEvent(
  { store, now, newId }: Pick<Dependencies, 'store' | 'now' | 'newId'>,
  event: DomainEvent,
  describeNews: NewsWriter,
): Promise<Notification | null> {
  const account = await store.accounts.byId(event.accountId);
  if (event.type === 'alias_changed' || event.type === 'identifier_changed') {
    await store.intents.supersedePendingTo(event.accountId, {
      alias: account?.alias ?? null,
      identifier: account?.identifier?.value ?? null,
    });
  }
  if (!account?.userId) {
    return null;
  }
  const { userId } = account;
  const news = await readNews({ store, now }, event, { ...account, userId });
  if (!news) {
    return null;
  }
  if (news.type === 'restriction_added') {
    await store.intents.cancelBlocked(userId, news.scope);
  }
  const isNotice = event.causedBy !== null && event.causedBy !== userId;
  if (isNotice && (await store.conversations.latestOf(userId)) === null) {
    // They never opened the app: the notice will be waiting for them.
    await store.conversations.create({ id: newId(), userId, at: now() });
  }
  await store.conversations.addSystemMessage(userId, describeNews(news, { isNotice }), now());
  return { userId, news };
}

/** What is saved in the conversation. A notice is also for the person, and not only for the agent. */
type NewsWriter = (news: AccountNews, options: { readonly isNotice: boolean }) => unknown;

/**
 * Processes the oldest pending event. The changes and the processed mark are saved together, so a
 * failure repeats the whole event. Open sessions are notified only after that.
 */
export const dispatchNextEvent =
  (
    deps: Dependencies,
    ports: {
      readonly describeNews: NewsWriter;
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
        const notification = await onEvent({ ...deps, store }, event, ports.describeNews);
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
