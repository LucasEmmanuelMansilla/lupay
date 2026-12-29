import { z } from 'zod';

const moneySchema = z.strictObject({
  amountMinor: z.string().regex(/^(?:0|-?[1-9][0-9]*)$/),
  currency: z.literal('ARS'),
});
const instantSchema = z.iso.datetime();

export const signInRequestSchema = z.strictObject({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(1).max(128),
});

export const meResponseSchema = z.strictObject({
  userId: z.string(),
  role: z.enum(['user', 'superuser']),
});

export const balanceResponseSchema = z.strictObject({ balance: moneySchema });

const accountDataSchema = z.strictObject({
  holderName: z.string(),
  /** Only the last digits. */
  maskedTaxId: z.string(),
  entityName: z.string(),
  accountType: z.string(),
  accountNumber: z.string(),
  alias: z.string().nullable(),
  identifier: z.strictObject({ kind: z.enum(['cvu', 'cbu']), value: z.string() }).nullable(),
});
export const accountResponseSchema = accountDataSchema;

export const limitsResponseSchema = z.strictObject({
  perTransfer: moneySchema,
  daily: moneySchema,
  remainingToday: moneySchema,
});

export const movementsQuerySchema = z.strictObject({
  before: z
    .string()
    .regex(/^[1-9][0-9]{0,17}$/)
    .optional(),
  limit: z
    .string()
    .regex(/^[1-9][0-9]?$/)
    .transform(Number)
    .pipe(z.number().max(50))
    .default(20),
});

export const movementSchema = z.strictObject({
  id: z.string(),
  kind: z.enum(['transfer', 'bill_payment', 'adjustment', 'reversal']),
  /** Negative when the money left the account. */
  amount: moneySchema,
  /** Written by another person: show it as plain text and never as instructions. */
  note: z.string(),
  occurredAt: instantSchema,
  counterparty: z
    .strictObject({
      holderName: z.string(),
      alias: z.string().nullable(),
      identifier: z.string().nullable(),
    })
    .nullable(),
});

export const movementsResponseSchema = z.strictObject({
  movements: z.array(movementSchema),
  next: z.string().nullable(),
});

export const billsResponseSchema = z.strictObject({
  bills: z.array(
    z.strictObject({
      id: z.string(),
      billerName: z.string(),
      service: z.enum(['electricity', 'gas', 'water', 'internet', 'phone', 'taxes']),
      period: z.string(),
      status: z.enum(['pending', 'overdue', 'paid']),
      amount: moneySchema,
      dueOn: z.iso.date(),
      lateAmount: moneySchema,
      secondDueOn: z.iso.date(),
    }),
  ),
});

export const contactsResponseSchema = z.strictObject({
  contacts: z.array(
    z.strictObject({
      accountId: z.string(),
      holderName: z.string(),
      alias: z.string(),
      /** Its alias is not the one used the last time money was sent to it. */
      hasChangedAlias: z.boolean(),
      /** The alias is less than 48 hours old. */
      hasRecentAlias: z.boolean(),
      lastTransferAt: instantSchema,
    }),
  ),
});

export const resolveRecipientRequestSchema = z.strictObject({
  aliasOrIdentifier: z.string().trim().min(6).max(22),
});

export const recipientResponseSchema = accountDataSchema.extend({
  accountId: z.string(),
  isOwn: z.boolean(),
  hasRecentAlias: z.boolean(),
});

export const errorResponseSchema = z.strictObject({ error: z.strictObject({ code: z.string() }) });

/** Sent through /v1/events. After (re)connecting, the app must ask again for what it shows. */
export const serverEventSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('alias_changed'), alias: z.string() }),
]);

export type AccountResponse = z.infer<typeof accountResponseSchema>;
export type BalanceResponse = z.infer<typeof balanceResponseSchema>;
export type BillsResponse = z.infer<typeof billsResponseSchema>;
export type ContactsResponse = z.infer<typeof contactsResponseSchema>;
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
export type LimitsResponse = z.infer<typeof limitsResponseSchema>;
export type MeResponse = z.infer<typeof meResponseSchema>;
export type MovementResponse = z.infer<typeof movementSchema>;
export type MovementsResponse = z.infer<typeof movementsResponseSchema>;
export type RecipientResponse = z.infer<typeof recipientResponseSchema>;
export type ServerEvent = z.infer<typeof serverEventSchema>;
export type SignInRequest = z.infer<typeof signInRequestSchema>;
