import type { Money } from './money.ts';

type DomainErrorCode =
  | 'ACCOUNT_IS_OWN'
  | 'ADJUSTMENT_LIMIT_EXCEEDED'
  | 'ALIAS_CHANGE_LIMIT'
  | 'ALIAS_TAKEN'
  | 'BILL_ALREADY_PAID'
  | 'CAPABILITY_BLOCKED'
  | 'IDEMPOTENCY_CONFLICT'
  | 'INTENT_CONTENT_MISMATCH'
  | 'INTENT_EXPIRED'
  | 'INTENT_NOT_FOUND'
  | 'INTENT_NOT_PENDING'
  | 'INTENT_SUPERSEDED'
  | 'INVALID_AMOUNT'
  | 'INVALID_BILL'
  | 'INVALID_DATE'
  | 'INVALID_EXPIRATION'
  | 'REASON_REQUIRED'
  | 'RESTRICTION_NOT_ACTIVE'
  | 'REVERSAL_MISMATCH'
  | 'TRANSACTION_ALREADY_EXISTS'
  | 'TRANSACTION_ALREADY_REVERSED'
  | 'TRANSACTION_NOT_FOUND'
  | 'TRANSACTION_UNBALANCED';

/** Stable codes: the app translates them and the agent receives them as data. */
export type DomainError =
  | { readonly code: DomainErrorCode }
  | { readonly code: 'INSUFFICIENT_FUNDS'; readonly missing: Money }
  | {
      readonly code: 'TRANSFER_LIMIT_EXCEEDED';
      readonly limit: 'per_transfer' | 'daily';
      /** The most that can still be sent under the limit that failed. */
      readonly available: Money;
    };
