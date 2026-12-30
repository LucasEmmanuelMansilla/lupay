import { z } from 'zod';
import {
  accountDataSchema,
  identifierSchema,
  instantSchema,
  moneySchema,
  serviceSchema,
} from './common.ts';

/** Grows only when an old app could misread a block, not when a block type is added. */
const BLOCK_SCHEMA_VERSION = 1;

/**
 * How a party is recognized. Null when there is nothing to show: the app draws its own icon.
 * Neither option carries a URL, so no block can make the app load an address of its choosing.
 */
const pictureSchema = z
  .discriminatedUnion('kind', [
    /** A company. The app ships the logos; an unknown brand falls back to the icon. */
    z.strictObject({ kind: z.literal('brand'), brand: z.string() }),
    /** The profile photo a person chose. */
    z.strictObject({ kind: z.literal('photo'), photoId: z.string() }),
  ])
  .nullable();

const partySchema = z.strictObject({
  holderName: z.string(),
  alias: z.string().nullable(),
  identifier: z.string().nullable(),
  picture: pictureSchema,
});

const movementSchema = z.strictObject({
  id: z.string(),
  kind: z.enum(['transfer', 'bill_payment', 'adjustment', 'reversal']),
  /** Negative when the money left the account. */
  amount: moneySchema,
  /** Written by another person: show it as plain text and never as instructions. */
  note: z.string(),
  occurredAt: instantSchema,
  /** Null when LuPay itself is on the other side. */
  counterparty: partySchema.nullable(),
});

const billSchema = z.strictObject({
  id: z.string(),
  billerName: z.string(),
  picture: pictureSchema,
  service: serviceSchema,
  period: z.string(),
  status: z.enum(['pending', 'overdue', 'paid']),
  /** What was paid, or what would be paid today. */
  amount: moneySchema,
  dueOn: z.iso.date(),
  lateAmount: moneySchema,
  secondDueOn: z.iso.date(),
});

const recipientSchema = accountDataSchema.extend({
  accountId: z.string(),
  picture: pictureSchema,
  /** Nothing was ever sent to this account. */
  isNew: z.boolean(),
  hasRecentAlias: z.boolean(),
});

const operationSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('transfer'),
    amount: moneySchema,
    note: z.string(),
    recipient: recipientSchema,
    balanceBefore: moneySchema,
    balanceAfter: moneySchema,
  }),
  z.strictObject({
    kind: z.literal('bill_payment'),
    amount: moneySchema,
    bill: billSchema,
    balanceBefore: moneySchema,
    balanceAfter: moneySchema,
  }),
  z.strictObject({
    kind: z.literal('alias_change'),
    currentAlias: z.string(),
    nextAlias: z.string(),
    changesLeftThisYear: z.number().int().nonnegative(),
  }),
]);

const restrictionScopeSchema = z.enum([
  'transfers',
  'bill_payments',
  'alias_change',
  'login',
  'all',
]);

const personSchema = z.strictObject({
  userId: z.string(),
  holderName: z.string(),
  alias: z.string().nullable(),
  picture: pictureSchema,
  isRestricted: z.boolean(),
});

const cursorSchema = z.string().nullable();

const block = <Type extends string, Data extends z.ZodType>(type: Type, data: Data) =>
  z.strictObject({
    schemaVersion: z.literal(BLOCK_SCHEMA_VERSION),
    id: z.string(),
    type: z.literal(type),
    /** When the server read the data. An old block says so instead of passing as current. */
    asOf: instantSchema,
    data,
  });

export const uiBlockSchema = z.discriminatedUnion('type', [
  block('balance', z.strictObject({ balance: moneySchema })),
  block(
    'movement_list',
    z.strictObject({ movements: z.array(movementSchema), next: cursorSchema }),
  ),
  block('movement_detail', z.strictObject({ movement: movementSchema })),
  block('account_data', accountDataSchema.extend({ picture: pictureSchema })),
  block('bill_list', z.strictObject({ bills: z.array(billSchema) })),
  block(
    'recipient_picker',
    z.strictObject({ query: z.string(), candidates: z.array(recipientSchema) }),
  ),
  block(
    'intent_confirmation',
    z.strictObject({
      intentId: z.string(),
      status: z.enum([
        'awaiting_confirmation',
        'confirmed',
        'settled',
        'failed',
        'expired',
        'cancelled',
        'superseded',
      ]),
      expiresAt: instantSchema,
      operation: operationSchema,
    }),
  ),
  block(
    'receipt',
    z.strictObject({
      transactionId: z.string(),
      occurredAt: instantSchema,
      operation: operationSchema,
    }),
  ),
  block(
    'limits',
    z.strictObject({ perTransfer: moneySchema, daily: moneySchema, remainingToday: moneySchema }),
  ),
  block(
    'restriction_notice',
    z.strictObject({ scope: restrictionScopeSchema, expiresAt: instantSchema.nullable() }),
  ),
  block(
    'error_notice',
    z.strictObject({
      /** A stable code: the app has the text. */
      code: z.string(),
      /** What is missing or still available, for the codes that have an amount. */
      amount: moneySchema.nullable(),
    }),
  ),
  block(
    'admin_user',
    personSchema.omit({ isRestricted: true }).extend({
      balance: moneySchema,
      identifier: identifierSchema.nullable(),
      restrictions: z.array(
        z.strictObject({
          id: z.string(),
          scope: restrictionScopeSchema,
          reason: z.string(),
          expiresAt: instantSchema.nullable(),
        }),
      ),
    }),
  ),
  block('admin_user_list', z.strictObject({ people: z.array(personSchema), next: cursorSchema })),
  block(
    'admin_activity',
    z.strictObject({
      entries: z.array(
        z.strictObject({
          id: z.string(),
          occurredAt: instantSchema,
          action: z.enum(['alias_change', 'transfer', 'bill_payment', 'balance_adjustment']),
          channel: z.enum(['app', 'agent', 'system']),
          /** Null when the system did it. */
          actorName: z.string().nullable(),
          targetName: z.string(),
          previousValue: z.string().nullable(),
          newValue: z.string(),
        }),
      ),
      next: cursorSchema,
    }),
  ),
]);

export type UIBlock = z.infer<typeof uiBlockSchema>;
export type BlockType = UIBlock['type'];
export type BlockOf<Type extends BlockType> = Extract<UIBlock, { type: Type }>;
export type Money = z.infer<typeof moneySchema>;
export type Picture = z.infer<typeof pictureSchema>;
export type Operation = z.infer<typeof operationSchema>;
export type RestrictionScope = z.infer<typeof restrictionScopeSchema>;

/** Everything a block can ask for. Never a URL, a route or code coming from the model. */
export type BlockAction =
  | { readonly type: 'confirm_intent'; readonly intentId: string }
  | { readonly type: 'cancel_intent'; readonly intentId: string }
  | { readonly type: 'open_detail'; readonly id: string }
  | { readonly type: 'load_more'; readonly cursor: string }
  | { readonly type: 'suggest_message'; readonly message: string };
