import { z } from 'zod';

// Pieces shared by the API responses and the blocks. Not exported from the package.

export const moneySchema = z.strictObject({
  amountMinor: z.string().regex(/^(?:0|-?[1-9][0-9]*)$/),
  currency: z.literal('ARS'),
});

export const instantSchema = z.iso.datetime();

const serviceSchema = z.enum(['electricity', 'gas', 'water', 'internet', 'phone', 'taxes']);

export const identifierSchema = z.strictObject({
  kind: z.enum(['cvu', 'cbu']),
  value: z.string(),
});

export const accountDataSchema = z.strictObject({
  holderName: z.string(),
  /** Only the last digits. */
  maskedTaxId: z.string(),
  entityName: z.string(),
  accountType: z.string(),
  accountNumber: z.string(),
  alias: z.string().nullable(),
  identifier: identifierSchema.nullable(),
});

/**
 * How a party is recognized. Null when there is nothing to show: the app draws its own icon.
 * Neither option carries a URL, so no block can make the app load an address of its choosing.
 */
export const pictureSchema = z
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

export const movementSchema = z.strictObject({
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

export const billSchema = z.strictObject({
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

export const restrictionScopeSchema = z.enum([
  'transfers',
  'bill_payments',
  'alias_change',
  'login',
  'all',
]);

/** An intent that is still being drafted never leaves the server. */
export const intentStatusSchema = z.enum([
  'awaiting_confirmation',
  'confirmed',
  'settled',
  'failed',
  'expired',
  'cancelled',
  'superseded',
]);

/**
 * What the app can ask for without the model. It answers with the same blocks. The server only
 * accepts the ones of the role of the session.
 */
export const shortcutSchema = z.enum([
  'balance',
  'movements',
  'bills',
  'account',
  'limits',
  'activity',
  'admin_people',
  'admin_person',
  'admin_movements',
  'admin_activity',
]);

/** What a shortcut is about. Who and what to search are only for the superuser. */
export const shortcutSubjectSchema = z.strictObject({
  userId: z.string().min(1).max(64).optional(),
  query: z.string().trim().min(2).max(60).optional(),
  /** Where the next page starts. */
  before: z.string().min(1).max(64).optional(),
});

export type Shortcut = z.infer<typeof shortcutSchema>;
export type ShortcutSubject = z.infer<typeof shortcutSubjectSchema>;
