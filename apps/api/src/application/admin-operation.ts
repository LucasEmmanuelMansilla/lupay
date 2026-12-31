import {
  ADJUSTMENTS_ACCOUNT_ID,
  checkAliasOwnership,
  err,
  LedgerTransaction,
  Money,
  ok,
  parseAccountIdentifier,
  parseReason,
  planBalanceAdjustment,
  Restriction,
  TransferNote,
  type DomainError,
  type Instant,
  type RestrictionScope,
  type Result,
} from '@lupay/domain';
import { checkNewAlias, replaceAliasIn } from './change-alias.ts';
import type {
  Actor,
  AdminOperationContent,
  Dependencies,
  DomainEvent,
  Identifier,
  Store,
} from './ports.ts';
import { findTarget, type Target } from './superuser.ts';

/** What the superuser asks for. Who may be named and why are the same for all of them. */
export type AdminOperationRequest = {
  readonly targetUserId: string;
  readonly reason: string;
} & (
  | {
      readonly kind: 'balance_adjustment';
      /** Negative to remove. */
      readonly amount: Money;
    }
  | { readonly kind: 'admin_alias_change'; readonly alias: string }
  | { readonly kind: 'identifier_change'; readonly identifier: string }
  | {
      readonly kind: 'restriction';
      readonly scope: RestrictionScope;
      readonly expiresAt: Instant | null;
    }
  | { readonly kind: 'restriction_lift'; readonly restrictionId: string }
);

export type AdminOperationView = { readonly target: Target; readonly reason: string } & (
  | {
      readonly kind: 'balance_adjustment';
      readonly requested: Money;
      /** Removing more than there is leaves the account at zero. */
      readonly applied: Money;
      readonly balanceBefore: Money;
      readonly balanceAfter: Money;
    }
  | {
      readonly kind: 'admin_alias_change';
      readonly currentAlias: string;
      readonly nextAlias: string;
    }
  | {
      readonly kind: 'identifier_change';
      readonly current: Identifier | null;
      readonly next: Identifier;
    }
  | {
      readonly kind: 'restriction';
      readonly scope: RestrictionScope;
      readonly expiresAt: Instant | null;
    }
  | {
      readonly kind: 'restriction_lift';
      readonly restrictionId: string;
      readonly scope: RestrictionScope;
      readonly expiresAt: Instant | null;
    }
);

type ViewOf<Kind extends AdminOperationView['kind']> = Extract<
  AdminOperationView,
  { readonly kind: Kind }
>;

type AdminOperationPlan = {
  readonly content: AdminOperationContent;
  readonly view: AdminOperationView;
  /** Nothing can block the superuser from doing their job. */
  readonly capability: null;
  readonly subject: string;
  readonly targetAccountId: string;
};

/** In milliseconds, as text: the content of an intent and the audit only hold text. */
const writeInstant = (instant: Instant | null) => instant?.toString() ?? '';

async function checkNewIdentifier(
  store: Store,
  target: Target,
  value: string,
): Promise<Result<Identifier, DomainError>> {
  const parsed = parseAccountIdentifier(value);
  if (!parsed.ok) {
    return parsed;
  }
  const next = parsed.value;
  const owner = await store.accounts.findByIdentifier(next.value);
  if (!owner) {
    return ok({ kind: next.kind, value: next.value });
  }
  if (owner.accountId !== target.id) {
    return err({ code: 'IDENTIFIER_TAKEN' });
  }
  return err({ code: owner.isActive ? 'IDENTIFIER_UNCHANGED' : 'IDENTIFIER_RETIRED' });
}

/** The rules of each operation, against the data of this moment. */
async function look(
  store: Store,
  target: Target,
  reason: string,
  request: AdminOperationRequest,
  { actorUserId, at }: { readonly actorUserId: string; readonly at: Instant },
): Promise<Result<AdminOperationView, DomainError>> {
  const common = { target, reason };
  switch (request.kind) {
    case 'balance_adjustment': {
      const balanceBefore = await store.ledger.balanceOf(target.id);
      const plan = planBalanceAdjustment({
        actorAccountId: (await store.accounts.ofUser(actorUserId))?.id ?? null,
        targetAccountId: target.id,
        requested: request.amount,
        balance: balanceBefore,
        reason,
      });
      return plan.ok
        ? ok({
            ...common,
            ...plan.value,
            kind: request.kind,
            balanceBefore,
            balanceAfter: balanceBefore.plus(plan.value.applied),
          })
        : plan;
    }
    case 'admin_alias_change': {
      const checked = await checkNewAlias(store, { accountId: target.id, alias: request.alias });
      if (!checked.ok) {
        return checked;
      }
      const { previous, next } = checked.value;
      // Only looks: the alias is taken when the change is confirmed.
      const owner = await store.accounts.findByAlias(next);
      const ownership = checkAliasOwnership(owner?.accountId ?? null, target.id);
      return ownership.ok
        ? ok({ ...common, kind: request.kind, currentAlias: previous, nextAlias: next })
        : ownership;
    }
    case 'identifier_change': {
      const next = await checkNewIdentifier(store, target, request.identifier);
      return next.ok
        ? ok({ ...common, kind: request.kind, current: target.identifier, next: next.value })
        : next;
    }
    case 'restriction': {
      const { scope, expiresAt } = request;
      const restriction = Restriction.create({
        id: '',
        scope,
        reason,
        authorId: actorUserId,
        createdAt: at,
        expiresAt,
      });
      return restriction.ok ? ok({ ...common, kind: request.kind, scope, expiresAt }) : restriction;
    }
    case 'restriction_lift': {
      const { restrictionId } = request;
      const found = await findRestriction(store, target, restrictionId);
      if (found?.statusAt(at) !== 'active') {
        return err({ code: 'RESTRICTION_NOT_ACTIVE' });
      }
      const { scope, expiresAt } = found.details;
      return ok({ ...common, kind: request.kind, restrictionId, scope, expiresAt });
    }
  }
}

const findRestriction = async (store: Store, target: Target, id: string) =>
  (await store.restrictions.ofUser(target.userId)).find(({ details }) => details.id === id);

function contentOf(view: AdminOperationView): AdminOperationContent {
  const { target, reason } = view;
  const common = {
    targetUserId: target.userId,
    targetAccountId: target.id,
    targetName: target.holderName,
    reason,
  };
  switch (view.kind) {
    case 'balance_adjustment':
      return { ...common, kind: view.kind, requestedMinor: view.requested.minor.toString() };
    case 'admin_alias_change': {
      const { kind, currentAlias, nextAlias } = view;
      return { ...common, kind, currentAlias, nextAlias };
    }
    case 'identifier_change':
      return {
        ...common,
        kind: view.kind,
        currentIdentifier: view.current?.value ?? '',
        nextIdentifier: view.next.value,
      };
    case 'restriction':
      return {
        ...common,
        kind: view.kind,
        scope: view.scope,
        expiresAt: writeInstant(view.expiresAt),
      };
    case 'restriction_lift': {
      const { kind, restrictionId, scope } = view;
      return { ...common, kind, restrictionId, scope };
    }
  }
}

/** Two operations about the same replace each other. */
function subjectOf({ kind, target, ...view }: AdminOperationView): string {
  const detail = 'restrictionId' in view ? view.restrictionId : 'scope' in view ? view.scope : '';
  return ['admin', kind, target.userId, detail].join(':');
}

export async function planAdminOperation(
  store: Store,
  { userId, at }: { readonly userId: string; readonly at: Instant },
  request: AdminOperationRequest,
): Promise<Result<AdminOperationPlan, DomainError>> {
  const target = await findTarget(store, { userId }, request.targetUserId);
  if (!target.ok) {
    return target;
  }
  const reason = parseReason(request.reason);
  if (!reason.ok) {
    return reason;
  }
  const seen = await look(store, target.value, reason.value, request, { actorUserId: userId, at });
  return seen.ok
    ? ok({
        view: seen.value,
        content: contentOf(seen.value),
        capability: null,
        subject: subjectOf(seen.value),
        targetAccountId: target.value.id,
      })
    : seen;
}

/** The request that would lead again to this content, if nothing changed since then. */
export function adminRequestOf(content: AdminOperationContent): AdminOperationRequest {
  const { targetUserId, reason } = content;
  const common = { targetUserId, reason };
  switch (content.kind) {
    case 'balance_adjustment':
      return {
        ...common,
        kind: content.kind,
        amount: Money.ofMinor(BigInt(content.requestedMinor)),
      };
    case 'admin_alias_change':
      return { ...common, kind: content.kind, alias: content.nextAlias };
    case 'identifier_change':
      return { ...common, kind: content.kind, identifier: content.nextIdentifier };
    case 'restriction': {
      const { kind, scope, expiresAt } = content;
      return { ...common, kind, scope, expiresAt: expiresAt === '' ? null : Number(expiresAt) };
    }
    case 'restriction_lift':
      return { ...common, kind: content.kind, restrictionId: content.restrictionId };
  }
}

/** Locking the account of the person also makes their own operations wait. */
export const accountsOfAdmin = ({ kind, targetAccountId }: AdminOperationContent) =>
  kind === 'balance_adjustment' ? [targetAccountId, ADJUSTMENTS_ACCOUNT_ID] : [targetAccountId];

type Execution = {
  readonly deps: Pick<Dependencies, 'newId'>;
  readonly store: Store;
  readonly actor: Actor;
  readonly at: Instant;
};

const announce = (
  { store, actor, at }: Execution,
  target: Target,
  type: DomainEvent['type'],
  subjectId: string | null,
) => store.outbox.append({ type, accountId: target.id, causedBy: actor.userId, subjectId }, at);

/** Adds or removes money as a balanced entry, never by writing a balance (INV-3). */
async function adjustBalance(
  execution: Execution,
  { target, reason, requested, applied, balanceBefore, balanceAfter }: ViewOf<'balance_adjustment'>,
  intentId: string,
): Promise<Result<string, DomainError>> {
  const { deps, store, actor, at } = execution;
  const transaction = LedgerTransaction.create({
    id: deps.newId(),
    idempotencyKey: `${actor.userId}:intent:${intentId}`,
    kind: 'adjustment',
    occurredAt: at,
    entries: [
      { accountId: ADJUSTMENTS_ACCOUNT_ID, amount: applied.negated() },
      { accountId: target.id, amount: applied },
    ],
  });
  if (!transaction.ok) {
    return transaction;
  }
  const transactionId = transaction.value.id;
  // The reason is an internal note, and the person reads the note of the movement.
  await store.ledger.append(transaction.value, TransferNote.empty);
  await announce(execution, target, 'balance_adjusted', transactionId);
  await store.audit.append({
    occurredAt: at,
    actorUserId: actor.userId,
    channel: actor.channel,
    action: 'balance_adjustment',
    accountId: target.id,
    previousValue: { balanceMinor: balanceBefore.minor.toString() },
    newValue: {
      transactionId,
      requestedMinor: requested.minor.toString(),
      amountMinor: applied.minor.toString(),
      balanceMinor: balanceAfter.minor.toString(),
      reason,
    },
  });
  return ok(transactionId);
}

/** Value, history, event and audit are written together or not at all (INV-11). */
async function changeIdentifier(
  execution: Execution,
  { target, reason, current, next }: ViewOf<'identifier_change'>,
): Promise<Result<void, DomainError>> {
  const { store, actor, at } = execution;
  if (!(await store.identifiers.replace({ accountId: target.id, next, at }))) {
    return err({ code: 'IDENTIFIER_TAKEN' });
  }
  await announce(execution, target, 'identifier_changed', null);
  await store.audit.append({
    occurredAt: at,
    actorUserId: actor.userId,
    channel: actor.channel,
    action: 'identifier_change',
    accountId: target.id,
    previousValue: current && { kind: current.kind, identifier: current.value },
    newValue: { kind: next.kind, identifier: next.value, reason },
  });
  return ok(undefined);
}

async function restrict(
  execution: Execution,
  { target, reason, scope, expiresAt }: ViewOf<'restriction'>,
): Promise<Result<void, DomainError>> {
  const { deps, store, actor, at } = execution;
  const id = deps.newId();
  const details = { id, scope, reason, authorId: actor.userId, createdAt: at, expiresAt };
  const restriction = Restriction.create(details);
  if (!restriction.ok) {
    return restriction;
  }
  await store.restrictions.add(target.userId, restriction.value);
  if (restriction.value.blocks('login', at)) {
    await store.sessions.closeAll(target.userId);
  }
  // Whatever was waiting is cancelled when the event is processed. From now on it already fails.
  await announce(execution, target, 'restriction_added', id);
  await store.audit.append({
    occurredAt: at,
    actorUserId: actor.userId,
    channel: actor.channel,
    action: 'restriction',
    accountId: target.id,
    previousValue: null,
    newValue: { restrictionId: id, scope, expiresAt: writeInstant(expiresAt), reason },
  });
  return ok(undefined);
}

async function liftRestriction(
  execution: Execution,
  { target, reason, restrictionId, scope, expiresAt }: ViewOf<'restriction_lift'>,
): Promise<Result<void, DomainError>> {
  const { store, actor, at } = execution;
  const lifted = (await findRestriction(store, target, restrictionId))?.lift(actor.userId, at);
  if (!lifted?.ok) {
    return lifted ?? err({ code: 'RESTRICTION_NOT_ACTIVE' });
  }
  await store.restrictions.lift(lifted.value);
  await announce(execution, target, 'restriction_lifted', restrictionId);
  await store.audit.append({
    occurredAt: at,
    actorUserId: actor.userId,
    channel: actor.channel,
    action: 'restriction_lift',
    accountId: target.id,
    previousValue: { restrictionId, scope, expiresAt: writeInstant(expiresAt) },
    newValue: { reason },
  });
  return ok(undefined);
}

/**
 * Does what was just planned, inside the same transaction and with the account locked. Returns the
 * number of the operation.
 */
export async function executeAdminOperation(
  deps: Pick<Dependencies, 'now' | 'newId'>,
  store: Store,
  actor: Actor,
  { intentId, view }: { readonly intentId: string; readonly view: AdminOperationView },
): Promise<Result<string, DomainError>> {
  const at = deps.now();
  const execution = { deps, store, actor, at };
  const run = (): Promise<Result<unknown, DomainError>> => {
    switch (view.kind) {
      case 'balance_adjustment':
        return adjustBalance(execution, view, intentId);
      case 'admin_alias_change': {
        const { target, reason, currentAlias: previous, nextAlias: next } = view;
        return replaceAliasIn(store, actor, { accountId: target.id, previous, next, at, reason });
      }
      case 'identifier_change':
        return changeIdentifier(execution, view);
      case 'restriction':
        return restrict(execution, view);
      case 'restriction_lift':
        return liftRestriction(execution, view);
    }
  };
  const done = await run();
  if (!done.ok) {
    return done;
  }
  return ok(typeof done.value === 'string' ? done.value : intentId);
}
