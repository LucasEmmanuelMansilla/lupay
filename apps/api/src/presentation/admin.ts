import type { BlockOf, Operation, RestrictionScope, ServerEvent } from '@lupay/contracts';
import { Money } from '@lupay/domain';
import type { OwnActivity } from '../application/account-queries.ts';
import type { AdminOperationView } from '../application/admin-operation.ts';
import type {
  Activity,
  PersonDetail,
  PersonMovements,
  PersonSummary,
} from '../application/admin-queries.ts';
import type { Account, AccountNews, AuditEntry } from '../application/ports.ts';
import { pictureOf, presentMovement } from './wallet.ts';

const toIso = (instant: number | null) =>
  instant === null ? null : new Date(instant).toISOString();

const presentPerson = ({ userId, holderName, alias, brand }: Account) => ({
  userId: userId ?? '',
  holderName,
  alias,
  picture: pictureOf(brand),
});

export function presentAdminOperation(view: AdminOperationView): Operation {
  const common = { target: presentPerson(view.target), reason: view.reason };
  switch (view.kind) {
    case 'balance_adjustment':
      return {
        ...common,
        kind: view.kind,
        requested: view.requested.toJSON(),
        applied: view.applied.toJSON(),
        balanceBefore: view.balanceBefore.toJSON(),
        balanceAfter: view.balanceAfter.toJSON(),
      };
    case 'admin_alias_change': {
      const { kind, currentAlias, nextAlias } = view;
      return { ...common, kind, currentAlias, nextAlias };
    }
    case 'identifier_change': {
      const { kind, current, next } = view;
      return { ...common, kind, current, next };
    }
    case 'restriction':
    case 'restriction_lift': {
      const { kind, scope } = view;
      return { ...common, kind, scope, expiresAt: toIso(view.expiresAt) };
    }
  }
}

export const presentPeople = (
  query: string | null,
  { people, next }: { readonly people: readonly PersonSummary[]; readonly next: string | null },
): BlockOf<'admin_user_list'>['data'] => ({
  query,
  people: people.map(({ account, isRestricted }) => ({ ...presentPerson(account), isRestricted })),
  next,
});

export const presentPersonDetail = ({
  account,
  balance,
  restrictions,
}: PersonDetail): BlockOf<'admin_user'>['data'] => ({
  ...presentPerson(account),
  balance: balance.toJSON(),
  identifier: account.identifier,
  restrictions: restrictions.map(({ details: { id, scope, reason, expiresAt } }) => ({
    id,
    scope,
    reason,
    expiresAt: toIso(expiresAt),
  })),
});

export const presentPersonMovements = ({
  account,
  movements,
  next,
}: PersonMovements): BlockOf<'admin_movement_list'>['data'] => ({
  person: presentPerson(account),
  movements: movements.map(presentMovement),
  next: next?.toString() ?? null,
});

type AuditValue = BlockOf<'admin_activity'>['data']['entries'][number]['newValue'];

const SCOPES: ReadonlySet<string> = new Set<RestrictionScope>([
  'transfers',
  'bill_payments',
  'alias_change',
  'login',
  'all',
]);
const isScope = (text: string): text is RestrictionScope => SCOPES.has(text);

/** Only what a person can read. Internal ids stay in the audit. */
function presentValue(value: AuditEntry['newValue'] | null): AuditValue {
  if (!value) {
    return null;
  }
  const { alias, identifier, scope, expiresAt, amountMinor } = value;
  if (scope !== undefined && isScope(scope)) {
    return { kind: 'scope', scope, expiresAt: toIso(expiresAt ? Number(expiresAt) : null) };
  }
  if (amountMinor !== undefined) {
    return { kind: 'money', amount: Money.ofMinor(BigInt(amountMinor)).toJSON() };
  }
  const text = alias ?? identifier;
  return text === undefined ? null : { kind: 'text', text };
}

export const presentActivity = ({
  userId,
  entries,
  next,
}: Activity): BlockOf<'admin_activity'>['data'] => ({
  userId,
  entries: entries.map((entry) => ({
    id: entry.id.toString(),
    occurredAt: new Date(entry.occurredAt).toISOString(),
    action: entry.action,
    channel: entry.channel,
    actorName: entry.actorName,
    // Without an account it is the superuser, who did it to themselves.
    targetName: entry.targetName ?? entry.actorName ?? 'LuPay',
    previousValue: presentValue(entry.previousValue),
    newValue: presentValue(entry.newValue),
    reason: entry.newValue['reason'] ?? null,
  })),
  next: next?.toString() ?? null,
});

/** For the person themselves: what changed, but neither who of LuPay did it nor why. */
export const presentOwnActivity = ({
  entries,
  next,
}: OwnActivity): BlockOf<'activity_list'>['data'] => ({
  entries: entries.map(({ id, occurredAt, action, channel, isOwn, previousValue, newValue }) => ({
    id: id.toString(),
    occurredAt: new Date(occurredAt).toISOString(),
    action,
    origin: isOwn && channel !== 'system' ? channel : 'lupay',
    previousValue: presentValue(previousValue),
    newValue: presentValue(newValue),
  })),
  next: next?.toString() ?? null,
});

/** What the affected person learns: never the reason nor who did it. */
export function presentNews(news: AccountNews): ServerEvent {
  switch (news.type) {
    case 'alias_changed':
    case 'identifier_changed':
    case 'restriction_lifted':
      return news;
    case 'balance_adjusted':
      return { type: news.type, amount: news.amount.toJSON() };
    case 'restriction_added':
      return { type: news.type, scope: news.scope, expiresAt: toIso(news.expiresAt) };
  }
}
