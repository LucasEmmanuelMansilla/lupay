import {
  err,
  Intent,
  ok,
  type DomainError,
  type Instant,
  type Money,
  type Result,
  type TransferNote,
} from '@lupay/domain';
import { planOperation, type OperationRequest, type OperationView } from './operation.ts';
import type { Actor, Confirmation, Dependencies, Store } from './ports.ts';
import { resolveRecipient } from './resolve-recipient.ts';

/** What the agent understood. The destination is an address, which only this server resolves. */
export type PrepareRequest =
  | {
      readonly kind: 'transfer';
      readonly to: string;
      readonly amount: Money;
      readonly note: TransferNote;
    }
  | { readonly kind: 'bill_payment'; readonly billId: string }
  | { readonly kind: 'alias_change'; readonly alias: string };

export type PreparedIntent = Confirmation & {
  readonly expiresAt: Instant;
  readonly view: OperationView;
};

async function resolve(
  deps: Dependencies,
  store: Store,
  actor: Actor,
  request: PrepareRequest,
): Promise<Result<OperationRequest, DomainError>> {
  if (request.kind !== 'transfer') {
    return ok(request);
  }
  const { kind, to, amount, note } = request;
  const recipient = await resolveRecipient({ ...deps, store })(actor, { aliasOrIdentifier: to });
  return recipient.ok
    ? ok({ kind, toAccountId: recipient.value.account.id, amount, note })
    : recipient;
}

/**
 * Leaves an operation ready for its owner to confirm. It moves nothing: at most, it cancels what was
 * waiting about the same (INV-6).
 */
export const prepareIntent =
  (deps: Dependencies) =>
  (
    actor: Actor,
    {
      conversationId,
      replaces,
      request,
    }: {
      readonly conversationId: string;
      /** An intent this one corrects, for example because the recipient was another person. */
      readonly replaces: string | null;
      readonly request: PrepareRequest;
    },
  ): Promise<Result<PreparedIntent, DomainError>> =>
    deps.atomically(async (store) => {
      if ((await store.conversations.ownerOf(conversationId)) !== actor.userId) {
        return err({ code: 'CONVERSATION_NOT_FOUND' });
      }
      const own = await store.accounts.ofUser(actor.userId);
      if (!own) {
        return err({ code: 'ACCOUNT_NOT_FOUND' });
      }
      const resolved = await resolve(deps, store, actor, request);
      if (!resolved.ok) {
        return resolved;
      }
      const at = deps.now();
      const plan = await planOperation({ store, userId: actor.userId, own, at }, resolved.value);
      if (!plan.ok) {
        return plan;
      }
      const { content, view, capability, subject, targetAccountId } = plan.value;
      const contentHash = deps.fingerprint(content);
      const draft = Intent.draft({
        id: deps.newId(),
        ownerId: actor.userId,
        capability,
        contentHash,
      });
      const presented = draft.present(at);
      if (!presented.ok) {
        return presented;
      }
      const intent = presented.value;
      if (intent.expiresAt === null) {
        throw new Error('An intent shown to the person must expire');
      }
      const nonce = deps.newId();
      await store.intents.supersedeOwn({
        ownerId: actor.userId,
        subject,
        intentId: replaces,
        at,
      });
      await store.intents.add({
        intent,
        content,
        subject,
        targetAccountId,
        conversationId,
        nonce,
        createdAt: at,
        outcomeMessageId: null,
      });
      return ok({
        intentId: intent.details.id,
        contentHash,
        nonce,
        expiresAt: intent.expiresAt,
        view,
      });
    });
