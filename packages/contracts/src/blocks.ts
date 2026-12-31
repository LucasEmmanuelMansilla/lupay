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
  restrictionScopeSchema,
  type Shortcut,
  type ShortcutSubject,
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

/** Enough for the superuser to know who it is. */
const personSchema = z.strictObject({
  userId: z.string(),
  holderName: z.string(),
  alias: z.string().nullable(),
  picture: pictureSchema,
});

/** What the superuser does to the account of someone else. The affected person never sees it. */
const adminOperation = <Kind extends string, Shape extends z.ZodRawShape>(
  kind: Kind,
  shape: Shape,
) => z.strictObject({ kind: z.literal(kind), target: personSchema, reason: z.string(), ...shape });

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
  adminOperation('balance_adjustment', {
    /** Negative to remove money. */
    requested: moneySchema,
    /** Removing more than there is leaves the account at zero, so it may be less. */
    applied: moneySchema,
    balanceBefore: moneySchema,
    balanceAfter: moneySchema,
  }),
  adminOperation('admin_alias_change', { currentAlias: z.string(), nextAlias: z.string() }),
  adminOperation('identifier_change', {
    current: identifierSchema.nullable(),
    next: identifierSchema,
  }),
  adminOperation('restriction', {
    scope: restrictionScopeSchema,
    expiresAt: instantSchema.nullable(),
  }),
  adminOperation('restriction_lift', {
    scope: restrictionScopeSchema,
    expiresAt: instantSchema.nullable(),
  }),
]);

const cursorSchema = z.string().nullable();

/** What the audit keeps about a change. Amounts stay as amounts, so that the app can hide them. */
const auditValueSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('text'), text: z.string() }),
  z.strictObject({ kind: z.literal('money'), amount: moneySchema }),
  z.strictObject({
    kind: z.literal('scope'),
    scope: restrictionScopeSchema,
    expiresAt: instantSchema.nullable(),
  }),
]);

const auditActionSchema = z.enum([
  'alias_change',
  'transfer',
  'bill_payment',
  'balance_adjustment',
  'identifier_change',
  'restriction',
  'restriction_lift',
  'pin_change',
  'device_registration',
]);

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
    'activity_list',
    z.strictObject({
      entries: z.array(
        z.strictObject({
          id: z.string(),
          occurredAt: instantSchema,
          action: auditActionSchema,
          /** Where the person did it from, or `lupay` when it was not them. Never who nor why. */
          origin: z.enum(['app', 'agent', 'lupay']),
          previousValue: auditValueSchema.nullable(),
          newValue: auditValueSchema.nullable(),
        }),
      ),
      next: cursorSchema,
    }),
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
    personSchema.extend({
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
  block(
    'admin_user_list',
    z.strictObject({
      /** What was searched, to ask for the next page. Null when it is everyone. */
      query: z.string().nullable(),
      people: z.array(personSchema.extend({ isRestricted: z.boolean() })),
      next: cursorSchema,
    }),
  ),
  block(
    'admin_movement_list',
    z.strictObject({
      person: personSchema,
      movements: z.array(movementSchema),
      next: cursorSchema,
    }),
  ),
  block(
    'admin_activity',
    z.strictObject({
      /** Null when it is the activity of everyone. */
      userId: z.string().nullable(),
      entries: z.array(
        z.strictObject({
          id: z.string(),
          occurredAt: instantSchema,
          action: auditActionSchema,
          channel: z.enum(['app', 'agent', 'system']),
          /** Null when the system did it. */
          actorName: z.string().nullable(),
          targetName: z.string(),
          previousValue: auditValueSchema.nullable(),
          /** Null when saying what was done is enough. */
          newValue: auditValueSchema.nullable(),
          /** Internal note of the superuser. */
          reason: z.string().nullable(),
        }),
      ),
      next: cursorSchema,
    }),
  ),
  /** LuPay changed something of the account. It never says why nor who. */
  block(
    'account_notice',
    z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('alias_change'), alias: z.string() }),
      z.strictObject({ kind: z.literal('identifier_change'), identifier: identifierSchema }),
      z.strictObject({ kind: z.literal('balance_adjustment'), amount: moneySchema }),
      z.strictObject({ kind: z.literal('restriction_lift'), scope: restrictionScopeSchema }),
    ]),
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
  | ({ readonly type: 'run_shortcut'; readonly shortcut: Shortcut } & ShortcutSubject)
  | { readonly type: 'suggest_message'; readonly message: string };
