import type { Instant } from './calendar-date.ts';
import type { Capability, RestrictionScope } from './capability.ts';
import type { DomainError } from './errors.ts';
import { err, ok, type Result } from './result.ts';

type RestrictionDetails = {
  readonly id: string;
  readonly scope: RestrictionScope;
  /** Internal note: never shown to the restricted person. */
  readonly reason: string;
  readonly authorId: string;
  readonly createdAt: Instant;
  readonly expiresAt: Instant | null;
};

/** Limits what a person can do. It never prevents their account from receiving money. */
export class Restriction {
  readonly details: RestrictionDetails;
  readonly lifted: { readonly authorId: string; readonly at: Instant } | null;

  private constructor(details: RestrictionDetails, lifted: Restriction['lifted']) {
    this.details = details;
    this.lifted = lifted;
  }

  static create(details: RestrictionDetails): Result<Restriction, DomainError> {
    if (details.reason.trim() === '') {
      return err({ code: 'REASON_REQUIRED' });
    }
    if (details.expiresAt !== null && details.expiresAt <= details.createdAt) {
      return err({ code: 'INVALID_EXPIRATION' });
    }
    return ok(new Restriction(details, null));
  }

  statusAt(now: Instant): 'active' | 'expired' | 'lifted' {
    if (this.lifted) {
      return 'lifted';
    }
    const { expiresAt } = this.details;
    return expiresAt !== null && now >= expiresAt ? 'expired' : 'active';
  }

  blocks(capability: Capability, now: Instant): boolean {
    const { scope } = this.details;
    return this.statusAt(now) === 'active' && (scope === 'all' || scope === capability);
  }

  lift(authorId: string, now: Instant): Result<Restriction, DomainError> {
    return this.statusAt(now) === 'active'
      ? ok(new Restriction(this.details, { authorId, at: now }))
      : err({ code: 'RESTRICTION_NOT_ACTIVE' });
  }
}

export function checkCapability(
  restrictions: readonly Restriction[],
  capability: Capability,
  now: Instant,
): Result<void, DomainError> {
  const endOf = ({ details }: Restriction) => details.expiresAt ?? Number.POSITIVE_INFINITY;
  // With several at once, the one that ends last is the one that matters to the person.
  const [last] = restrictions
    .filter((restriction) => restriction.blocks(capability, now))
    .sort((a, b) => (endOf(a) < endOf(b) ? 1 : -1));
  if (!last) {
    return ok(undefined);
  }
  const { scope, expiresAt } = last.details;
  return err({ code: 'CAPABILITY_BLOCKED', scope, expiresAt });
}
