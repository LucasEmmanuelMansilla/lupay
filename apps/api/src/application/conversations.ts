import { err, ok, type DomainError, type Result } from '@lupay/domain';
import type { Actor, Dependencies, StoredMessage } from './ports.ts';

/** Runs the work only on a conversation of the person who asks. */
const inOwnConversation =
  <Input extends { readonly conversationId: string }, Output>(
    work: (deps: Dependencies, input: Input) => Promise<Output>,
  ) =>
  (deps: Dependencies) =>
  async (actor: Actor, input: Input): Promise<Result<Output, DomainError>> => {
    const owner = await deps.store.conversations.ownerOf(input.conversationId);
    // Same answer whether it does not exist or belongs to someone else.
    return owner === actor.userId
      ? ok(await work(deps, input))
      : err({ code: 'CONVERSATION_NOT_FOUND' });
  };

export const startConversation =
  ({ store, newId, now }: Dependencies) =>
  async (actor: Actor): Promise<string> => {
    const id = newId();
    await store.conversations.create({ id, userId: actor.userId, at: now() });
    return id;
  };

export const findLatestConversation =
  ({ store }: Dependencies) =>
  (actor: Actor): Promise<string | null> =>
    store.conversations.latestOf(actor.userId);

export const readConversation = inOwnConversation(
  ({ store }, { conversationId }: { readonly conversationId: string }) =>
    store.conversations.messagesOf(conversationId),
);

/** Returns the saved message. */
export const saveMessage = inOwnConversation(
  async (
    { store, now },
    message: {
      readonly conversationId: string;
      readonly role: 'user' | 'assistant';
      readonly content: unknown;
    },
  ): Promise<StoredMessage> => {
    const { conversationId, role, content } = message;
    const saved = { role, content, createdAt: now() };
    return { ...saved, id: await store.conversations.append(conversationId, saved) };
  },
);
