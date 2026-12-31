import type { RestrictionScope } from '@lupay/contracts';
import { err, Money, ok, type DomainError, type Result } from '@lupay/domain';
import type { JSONValue } from 'ai';
import type { Actor, AuditEntry, Movement } from '../application/ports.ts';
import type { PreparedIntent, PrepareRequest } from '../application/prepare-intent.ts';
import type { UseCases } from '../application/use-cases.ts';
import { parseArgentineTime, toArgentineTime } from './argentine-time.ts';
import type { BlockPresenter } from './blocks.ts';
import { createFind, describeChange, describeIdentifier } from './find.ts';

type AdminFinderDependencies = {
  readonly queries: UseCases['adminQueries'];
  readonly prepare: UseCases['intents']['prepare'];
  readonly present: BlockPresenter;
  readonly reportFailure: (error: unknown) => void;
};

/** Who and why, the same for every change. */
type Change = { readonly userId: string; readonly reason: string };
type Page = { readonly limit: number; readonly before: string | null };

const toCursor = (before: string | null) => (before === null ? null : BigInt(before));

/**
 * The model of the superuser never reads what other people wrote freely: notes and reasons only
 * reach the app. Whoever wrote them cannot give it orders (7.1).
 */
const describeMovement = (movement: Movement) => ({
  kind: movement.kind,
  direction: movement.amount.isNegative() ? 'sent' : 'received',
  amount: movement.amount.toDecimal().replace('-', ''),
  at: toArgentineTime(movement.occurredAt),
  counterpartyName: movement.counterparty?.holderName ?? null,
  hasNote: movement.note !== '',
});

const describeEntry = (entry: AuditEntry): JSONValue => ({
  action: entry.action,
  at: toArgentineTime(entry.occurredAt),
  by: entry.actorName ?? 'system',
  account: entry.targetName,
  ...describeChange(entry),
});

function describeIntent({ intentId, view }: PreparedIntent): JSONValue {
  if (!('target' in view)) {
    throw new Error('The superuser only prepares changes to other people');
  }
  const { target } = view;
  const common = {
    intentId,
    status: 'waiting_for_the_superuser',
    expiresInMinutes: 5,
    userId: target.userId,
    holderName: target.holderName,
  };
  switch (view.kind) {
    case 'balance_adjustment':
      return {
        ...common,
        requested: view.requested.toDecimal(),
        applied: view.applied.toDecimal(),
        balanceAfter: view.balanceAfter.toDecimal(),
      };
    case 'admin_alias_change':
      return { ...common, currentAlias: view.currentAlias, nextAlias: view.nextAlias };
    case 'identifier_change':
      return {
        ...common,
        current: describeIdentifier({ identifier: view.current }),
        next: describeIdentifier({ identifier: view.next }),
      };
    case 'restriction':
    case 'restriction_lift':
      return {
        ...common,
        scope: view.scope,
        until: view.expiresAt === null ? null : toArgentineTime(view.expiresAt),
      };
  }
}

/**
 * Answers for the superuser, whom the session names. Every use case checks the role again, and
 * preparing is as far as it goes (INV-6, INV-7).
 */
export function createAdminFinder(
  deps: AdminFinderDependencies,
  { actor, conversationId }: { readonly actor: Actor; readonly conversationId: string },
) {
  const { queries, present } = deps;
  const find = createFind(deps);

  const prepare = (request: Result<PrepareRequest, DomainError>) =>
    find(
      () =>
        request.ok
          ? deps.prepare(actor, { conversationId, replaces: null, request: request.value })
          : Promise.resolve(request),
      (prepared) => ({
        block: present.confirmation(prepared),
        forModel: describeIntent(prepared),
      }),
    );

  function readAdjustment(
    { userId: targetUserId, reason }: Change,
    direction: 'add' | 'remove',
    text: string,
  ): Result<PrepareRequest, DomainError> {
    const amount = Money.parseDecimal(text);
    if (!amount.ok) {
      return amount;
    }
    const signed = direction === 'add' ? amount.value : amount.value.negated();
    return ok({ kind: 'balance_adjustment', targetUserId, reason, amount: signed });
  }

  function readRestriction(
    { userId: targetUserId, reason }: Change,
    scope: RestrictionScope,
    until: string | null,
  ): Result<PrepareRequest, DomainError> {
    const expiresAt = until === null ? null : parseArgentineTime(until);
    return until !== null && expiresAt === null
      ? err({ code: 'INVALID_EXPIRATION' })
      : ok({ kind: 'restriction', targetUserId, reason, scope, expiresAt });
  }

  return {
    adminSearchUsers: ({ query, limit, before }: { readonly query: string | null } & Page) =>
      find(
        () => queries.searchPeople(actor, { query, limit, before }),
        (page) => ({
          block: present.people(query, page),
          forModel: {
            people: page.people.map(({ account, isRestricted }) => ({
              userId: account.userId,
              holderName: account.holderName,
              alias: account.alias,
              isRestricted,
            })),
            next: page.next,
          },
        }),
      ),
    adminGetUser: ({ userId }: { readonly userId: string }) =>
      find(
        () => queries.getPerson(actor, { targetUserId: userId }),
        (person) => ({
          block: present.person(person),
          forModel: {
            userId,
            holderName: person.account.holderName,
            alias: person.account.alias,
            identifier: describeIdentifier(person.account),
            balance: person.balance.toDecimal(),
            restrictions: person.restrictions.map(({ details }) => ({
              restrictionId: details.id,
              scope: details.scope,
              since: toArgentineTime(details.createdAt),
              until: details.expiresAt === null ? null : toArgentineTime(details.expiresAt),
            })),
          },
        }),
      ),
    adminListMovements: ({ userId, limit, before }: { readonly userId: string } & Page) =>
      find(
        () =>
          queries.listPersonMovements(actor, {
            targetUserId: userId,
            limit,
            before: toCursor(before),
          }),
        (page) => ({
          block: present.personMovements(page),
          forModel: {
            movements: page.movements.map(describeMovement),
            next: page.next?.toString() ?? null,
          },
        }),
      ),
    adminListActivity: ({ userId, limit, before }: { readonly userId: string | null } & Page) =>
      find(
        () =>
          queries.listActivity(actor, { targetUserId: userId, limit, before: toCursor(before) }),
        (page) => ({
          block: present.activity(page),
          forModel: {
            entries: page.entries.map(describeEntry),
            next: page.next?.toString() ?? null,
          },
        }),
      ),
    adminPrepareBalanceAdjustment: ({
      direction,
      amount,
      ...change
    }: Change & { readonly direction: 'add' | 'remove'; readonly amount: string }) =>
      prepare(readAdjustment(change, direction, amount)),
    adminPrepareAliasChange: ({
      userId: targetUserId,
      reason,
      alias,
    }: Change & { readonly alias: string }) =>
      prepare(ok({ kind: 'admin_alias_change', targetUserId, reason, alias })),
    adminPrepareIdentifierChange: ({
      userId: targetUserId,
      reason,
      kind: identifierKind,
      identifier,
    }: Change & { readonly kind: 'cvu' | 'cbu'; readonly identifier: string | null }) =>
      prepare(ok({ kind: 'identifier_change', targetUserId, reason, identifierKind, identifier })),
    adminPrepareRestriction: ({
      scope,
      until,
      ...change
    }: Change & { readonly scope: RestrictionScope; readonly until: string | null }) =>
      prepare(readRestriction(change, scope, until)),
    adminPrepareRestrictionLift: ({
      userId: targetUserId,
      reason,
      restrictionId,
    }: Change & { readonly restrictionId: string }) =>
      prepare(ok({ kind: 'restriction_lift', targetUserId, reason, restrictionId })),
  };
}

export type AdminFinder = ReturnType<typeof createAdminFinder>;
