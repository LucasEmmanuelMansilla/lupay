import { z } from 'zod';

// Pieces shared by the API responses and the blocks. Not exported from the package.

export const moneySchema = z.strictObject({
  amountMinor: z.string().regex(/^(?:0|-?[1-9][0-9]*)$/),
  currency: z.literal('ARS'),
});

export const instantSchema = z.iso.datetime();

export const serviceSchema = z.enum(['electricity', 'gas', 'water', 'internet', 'phone', 'taxes']);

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
