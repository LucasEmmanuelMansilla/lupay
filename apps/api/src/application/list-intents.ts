import { err, ok, type DomainError, type IntentStatus, type Result } from '@lupay/domain';
import type { Actor, Dependencies } from './ports.ts';

export type IntentState = { readonly intentId: string; readonly status: IntentStatus };

/** How each operation of a conversation ended, for the cards that are still on the screen. */
export const listIntents =
  ({ store, now }: Dependencies) =>
  async (
    actor: Actor,
    { conversationId }: { readonly conversationId: string },
  ): Promise<Result<readonly IntentState[], DomainError>> => {
    if ((await store.conversations.ownerOf(conversationId)) !== actor.userId) {
      return err({ code: 'CONVERSATION_NOT_FOUND' });
    }
    const intents = await store.intents.ofConversation(conversationId);
    return ok(
      intents.map(({ intent }) => {
        // Nobody marks it when the time passes: it is seen when someone looks.
        const expired = intent.expire(now());
        const { status } = expired.ok ? expired.value : intent;
        return { intentId: intent.details.id, status };
      }),
    );
  };
