import { z } from 'zod';
import {
  accountDataSchema,
  billSchema,
  identifierSchema,
  instantSchema,
  intentStatusSchema,
  moneySchema,
  movementSchema,
  pictureSchema,
  type Shortcut,
} from './common.ts';

/** Grows only when an old app could misread a block, not when a block type is added. */
const BLOCK_SCHEMA_VERSION = 1;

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
      status: intentStatusSchema,
      expiresAt: instantSchema,
      /** Both go back with the confirmation: they tie it to this content and to this card. */
      contentHash: z.string(),
      nonce: z.string(),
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
export type IntentStatus = z.infer<typeof intentStatusSchema>;
export type RestrictionScope = z.infer<typeof restrictionScopeSchema>;

/** Everything a block can ask for. Never a URL, a route or code coming from the model. */
export type BlockAction =
  | { readonly type: 'confirm_intent'; readonly intentId: string }
  | { readonly type: 'cancel_intent'; readonly intentId: string }
  | { readonly type: 'open_detail'; readonly id: string }
  | { readonly type: 'load_more'; readonly cursor: string }
  | { readonly type: 'run_shortcut'; readonly shortcut: Shortcut }
  | { readonly type: 'suggest_message'; readonly message: string };
