import type { Instant } from './calendar-date.ts';
import type { Capability } from './capability.ts';
import type { DomainError } from './errors.ts';
import { err, ok, type Result } from './result.ts';

const INTENT_LIFETIME_MS = 5 * 60 * 1000;

export type IntentStatus =
  | 'drafted'
  | 'awaiting_confirmation'
  | 'confirmed'
  | 'settled'
  | 'failed'
  | 'expired'
  | 'cancelled'
  | 'superseded';

type IntentDetails = {
  readonly id: string;
  readonly ownerId: string;
  /** What must stay unblocked for the operation; null for the superuser's own operations. */
  readonly capability: Capability | null;
  /** Hash of what the operation will do. A different content is a different intent. */
  readonly contentHash: string;
};

const NOT_PENDING: Result<never, DomainError> = err({ code: 'INTENT_NOT_PENDING' });

/** An operation prepared by the agent that only its owner can confirm, outside the chat. */
export class Intent {
  readonly details: IntentDetails;
  readonly status: IntentStatus;
  readonly expiresAt: Instant | null;

  private constructor(details: IntentDetails, status: IntentStatus, expiresAt: Instant | null) {
    this.details = details;
    this.status = status;
    this.expiresAt = expiresAt;
  }

  static draft(details: IntentDetails): Intent {
    return new Intent(details, 'drafted', null);
  }

  /** Only for intents read back from storage: it checks no transition. */
  static restore(details: IntentDetails, status: IntentStatus, expiresAt: Instant | null): Intent {
    return new Intent(details, status, expiresAt);
  }

  /** Shows it to the person and starts the countdown. */
  present(now: Instant): Result<Intent, DomainError> {
    return this.status === 'drafted'
      ? ok(new Intent(this.details, 'awaiting_confirmation', now + INTENT_LIFETIME_MS))
      : NOT_PENDING;
  }

  /** The caller must have verified the signature and must check the business rules again. */
  confirm(request: {
    readonly ownerId: string;
    readonly contentHash: string;
    readonly now: Instant;
  }): Result<Intent, DomainError> {
    if (request.ownerId !== this.details.ownerId) {
      return err({ code: 'INTENT_NOT_FOUND' }); // Same answer as an intent that does not exist.
    }
    if (this.status === 'superseded') {
      return err({ code: 'INTENT_SUPERSEDED' });
    }
    if (this.status === 'expired' || this.#hasExpiredAt(request.now)) {
      return err({ code: 'INTENT_EXPIRED' });
    }
    if (this.status !== 'awaiting_confirmation') {
      return NOT_PENDING;
    }
    return request.contentHash === this.details.contentHash
      ? ok(this.#to('confirmed'))
      : err({ code: 'INTENT_CONTENT_MISMATCH' });
  }

  settle(): Result<Intent, DomainError> {
    return this.#move('confirmed', 'settled');
  }

  fail(): Result<Intent, DomainError> {
    return this.#move('confirmed', 'failed');
  }

  cancel(): Result<Intent, DomainError> {
    return this.#move('awaiting_confirmation', 'cancelled');
  }

  supersede(): Result<Intent, DomainError> {
    return this.#move('awaiting_confirmation', 'superseded');
  }

  expire(now: Instant): Result<Intent, DomainError> {
    return this.#hasExpiredAt(now) ? ok(this.#to('expired')) : NOT_PENDING;
  }

  #hasExpiredAt(now: Instant): boolean {
    // Negated on purpose: an invalid time (NaN) must count as expired, never as valid.
    return (
      this.status === 'awaiting_confirmation' && this.expiresAt !== null && !(now < this.expiresAt)
    );
  }

  #move(from: IntentStatus, to: IntentStatus): Result<Intent, DomainError> {
    return this.status === from ? ok(this.#to(to)) : NOT_PENDING;
  }

  #to(status: IntentStatus): Intent {
    return new Intent(this.details, status, this.expiresAt);
  }
}
