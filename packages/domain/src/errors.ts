import type { RestrictionScope } from './capability.ts';
import type { Money } from './money.ts';

type DomainErrorCode =
  | 'ACCOUNT_EMPTY'
  | 'ACCOUNT_IS_OWN'
  | 'ACCOUNT_NOT_FOUND'
  | 'ADJUSTMENT_LIMIT_EXCEEDED'
  | 'ALIAS_CHANGE_LIMIT'
  | 'ALIAS_INVALID'
  | 'ALIAS_NOT_ACTIVE'
  | 'ALIAS_NOT_ALLOWED'
  | 'ALIAS_TAKEN'
  | 'ALIAS_UNCHANGED'
  | 'BILL_ALREADY_PAID'
  | 'BILL_NOT_FOUND'
  | 'CONVERSATION_NOT_FOUND'
  | 'DEVICE_NOT_RECOGNIZED'
  | 'DEVICE_NOT_TRUSTED'
  | 'IDEMPOTENCY_CONFLICT'
  | 'IDENTIFIER_RETIRED'
  | 'IDENTIFIER_TAKEN'
  | 'IDENTIFIER_UNCHANGED'
  | 'INTENT_CONTENT_MISMATCH'
  | 'INTENT_EXPIRED'
  | 'INTENT_NOT_FOUND'
  | 'INTENT_NOT_PENDING'
  | 'INTENT_SUPERSEDED'
  | 'INVALID_AMOUNT'
  | 'INVALID_BILL'
  | 'INVALID_DATE'
  | 'INVALID_EXPIRATION'
  | 'INVALID_IDENTIFIER'
  | 'INVALID_NOTE'
  | 'MOVEMENT_NOT_FOUND'
  | 'PASSWORD_INCORRECT'
  | 'PIN_INCORRECT'
  | 'PIN_INVALID'
  | 'PIN_NOT_SET'
  | 'REASON_REQUIRED'
  | 'RECIPIENT_NOT_FOUND'
  | 'RESTRICTION_NOT_ACTIVE'
  | 'REVERSAL_MISMATCH'
  | 'SUPERUSER_ONLY'
  | 'TRANSACTION_ALREADY_EXISTS'
  | 'TRANSACTION_ALREADY_REVERSED'
  | 'TRANSACTION_NOT_FOUND'
  | 'TRANSACTION_UNBALANCED'
  | 'USER_NOT_FOUND';

/** Stable codes: the app translates them and the agent receives them as data. */
export type DomainError =
  | { readonly code: DomainErrorCode }
  | {
      readonly code: 'CAPABILITY_BLOCKED';
      /** What the person may know about it. The reason is an internal note and stays out. */
      readonly scope: RestrictionScope;
      readonly expiresAt: number | null;
    }
  | { readonly code: 'TOO_MANY_ATTEMPTS'; readonly retryAfterMs: number }
  | { readonly code: 'INSUFFICIENT_FUNDS'; readonly missing: Money }
  | {
      readonly code: 'TRANSFER_LIMIT_EXCEEDED';
      readonly limit: 'per_transfer' | 'daily';
      /** The most that can still be sent under the limit that failed. */
      readonly available: Money;
    };
