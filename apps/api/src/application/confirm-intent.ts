import { err, ok, type DomainError, type Instant, type Result } from '@lupay/domain';
import { accountsOf, execute, planOperation, requestOf, type OperationView } from './operation.ts';
import type {
  Actor,
  Confirmation,
  Dependencies,
  Security,
  Store,
  StoredIntent,
  StoredMessage,
} from './ports.ts';
import { checkProof, type Proof } from './step-up.ts';

/** How an operation ended. It becomes part of the conversation as data of the server. */
export type Outcome = { readonly intentId: string } & (
  | {
      readonly status: 'settled';
      readonly operationId: string;
      readonly occurredAt: Instant;
      readonly view: OperationView;
    }
  | { readonly status: 'failed'; readonly error: DomainError }
  | { readonly status: 'cancelled' }
);

export type ConfirmationPorts = {
  readonly security: Security;
  /** What is saved in the conversation. Its form belongs to whoever shows it. */
  readonly describeOutcome: (outcome: Outcome) => unknown;
};

type ConfirmRequest = Confirmation & { readonly proof: Proof };

type Confirmed = {
  readonly status: 'settled' | 'failed';
  readonly message: StoredMessage;
};

/** The message that told how it ended, for whoever repeats the request (INV-5). */
async function findOutcome(store: Store, stored: StoredIntent): Promise<Confirmed | null> {
  const { intent, outcomeMessageId } = stored;
  const { status } = intent;
  if ((status !== 'settled' && status !== 'failed') || outcomeMessageId === null) {
    return null;
  }
  const message = await store.conversations.messageOf(outcomeMessageId);
  return message && { status, message };
}

async function close(
  store: Store,
  ports: ConfirmationPorts,
  stored: StoredIntent,
  outcome: Outcome,
  at: Instant,
): Promise<StoredMessage> {
  const message = {
    role: 'system' as const,
    content: ports.describeOutcome(outcome),
    createdAt: at,
  };
  const id = await store.conversations.append(stored.conversationId, message);
  await store.intents.close(outcome.intentId, outcome.status, id);
  return { ...message, id };
}

/** Everything or nothing: the intent, the operation, its audit and the receipt. */
async function settle(
  deps: Dependencies,
  ports: ConfirmationPorts,
  store: Store,
  actor: Actor,
  { intentId, contentHash }: Confirmation,
): Promise<Result<Confirmed, DomainError>> {
  const stored = await store.intents.lock(intentId, actor.userId);
  if (!stored) {
    return err({ code: 'INTENT_NOT_FOUND' });
  }
  const repeated = await findOutcome(store, stored);
  if (repeated) {
    return ok(repeated); // Another identical request finished while this one waited.
  }
  const at = deps.now();
  const confirmed = stored.intent.confirm({ ownerId: actor.userId, contentHash, now: at });
  if (!confirmed.ok) {
    return confirmed;
  }
  const own = await store.accounts.ofUser(actor.userId);
  if (!own) {
    return err({ code: 'ACCOUNT_NOT_FOUND' });
  }
  const { content } = stored;
  await store.accounts.lock(accountsOf(content, own.id));

  // Having been valid when it was prepared is not enough: everything is checked again.
  const request = requestOf(content);
  if (!request.ok) {
    return request;
  }
  const plan = await planOperation({ store, userId: actor.userId, own, at }, request.value);
  if (!plan.ok) {
    return plan;
  }
  if (deps.fingerprint(plan.value.content) !== contentHash) {
    // It would no longer do what the person saw: another alias, another name or another amount.
    return err({ code: 'INTENT_SUPERSEDED' });
  }
  const operation = await execute({ ...deps, now: () => at }, store, actor, { intentId, content });
  if (!operation.ok) {
    return operation;
  }
  const settled = confirmed.value.settle();
  if (!settled.ok) {
    return settled;
  }
  const outcome = {
    status: 'settled' as const,
    intentId,
    operationId: operation.value,
    occurredAt: at,
    view: plan.value.view,
  };
  return ok({ status: 'settled', message: await close(store, ports, stored, outcome, at) });
}

/** Leaves written why it was not done. The attempt itself was already undone. */
async function giveUp(
  deps: Dependencies,
  ports: ConfirmationPorts,
  store: Store,
  actor: Actor,
  { intentId, contentHash }: Confirmation,
  error: DomainError,
): Promise<Result<Confirmed | null, DomainError>> {
  const stored = await store.intents.lock(intentId, actor.userId);
  const at = deps.now();
  const confirmed = stored?.intent.confirm({ ownerId: actor.userId, contentHash, now: at });
  if (!stored || !confirmed?.ok) {
    return ok(null); // It was not the operation that failed: the intent no longer waited.
  }
  if (error.code === 'INTENT_SUPERSEDED') {
    const superseded = stored.intent.supersede();
    if (superseded.ok) {
      await store.intents.close(intentId, superseded.value.status, null);
    }
    return ok(null);
  }
  const outcome = { status: 'failed' as const, intentId, error };
  return ok({ status: 'failed', message: await close(store, ports, stored, outcome, at) });
}

/**
 * The only way in which a person moves money or changes their alias. It never goes through the
 * model nor the chat (INV-6), and repeating it does nothing twice (INV-5).
 */
export const confirmIntent =
  (deps: Dependencies, ports: ConfirmationPorts) =>
  async (person: Actor, request: ConfirmRequest): Promise<Result<Confirmed, DomainError>> => {
    // The person confirms in the app, but the agent prepared it: the audit says where it began.
    const actor: Actor = { ...person, channel: 'agent' };
    const { intentId, contentHash, nonce, proof } = request;
    const stored = await deps.store.intents.find(intentId, actor.userId);
    if (!stored) {
      return err({ code: 'INTENT_NOT_FOUND' });
    }
    const confirmation = { intentId, contentHash, nonce };
    if (stored.nonce !== nonce || stored.intent.details.contentHash !== contentHash) {
      return err({ code: 'INTENT_CONTENT_MISMATCH' });
    }
    const repeated = await findOutcome(deps.store, stored);
    if (repeated) {
      return ok(repeated);
    }
    // Before the proof: nobody spends an attempt of the PIN on something that cannot be done.
    const pending = stored.intent.confirm({ ownerId: actor.userId, contentHash, now: deps.now() });
    if (!pending.ok) {
      return pending;
    }
    const proven = await checkProof(deps, ports, actor.userId, confirmation, proof);
    if (!proven.ok) {
      return proven;
    }
    const done = await deps.atomically((store) => settle(deps, ports, store, actor, confirmation));
    if (done.ok) {
      return done;
    }
    const { error } = done;
    const failed = await deps.atomically((store) =>
      giveUp(deps, ports, store, actor, confirmation, error),
    );
    return failed.ok && failed.value ? ok(failed.value) : done;
  };

/** It asks for no proof: not doing something is always allowed. */
export const cancelIntent =
  (deps: Dependencies, ports: ConfirmationPorts) =>
  (actor: Actor, { intentId }: { readonly intentId: string }): Promise<Result<void, DomainError>> =>
    deps.atomically(async (store) => {
      const stored = await store.intents.lock(intentId, actor.userId);
      if (!stored) {
        return err({ code: 'INTENT_NOT_FOUND' });
      }
      const at = deps.now();
      if (stored.intent.expire(at).ok) {
        return err({ code: 'INTENT_EXPIRED' });
      }
      const cancelled = stored.intent.cancel();
      if (!cancelled.ok) {
        return cancelled;
      }
      await close(store, ports, stored, { status: 'cancelled', intentId }, at);
      return ok(undefined);
    });
