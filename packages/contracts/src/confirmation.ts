import { z } from 'zod';
import { chatMessageSchema } from './chat.ts';
import { intentStatusSchema } from './common.ts';

/** Hashes and signatures of 32 bytes, in hexadecimal. */
const digestSchema = z.string().regex(/^[0-9a-f]{64}$/);

const pinSchema = z.string().regex(/^[0-9]{6}$/);

/** Exactly what a phone signs. Both sides build it here, so that they cannot disagree. */
export const confirmationText = (confirmation: {
  readonly intentId: string;
  readonly contentHash: string;
  readonly nonce: string;
}) =>
  ['lupay.confirm.v1', confirmation.intentId, confirmation.contentHash, confirmation.nonce].join(
    '\n',
  );

/** Sent by the app outside the chat, after a fingerprint, a face or the PIN. */
export const confirmIntentRequestSchema = z.strictObject({
  contentHash: digestSchema,
  nonce: z.uuid(),
  proof: z.discriminatedUnion('method', [
    z.strictObject({
      method: z.literal('device'),
      deviceId: z.uuid(),
      signature: digestSchema,
    }),
    z.strictObject({ method: z.literal('pin'), pin: pinSchema }),
  ]),
});

export const confirmIntentResponseSchema = z.strictObject({
  status: z.enum(['settled', 'failed']),
  /** The receipt, or why it could not be done. It is already part of the conversation. */
  messages: z.array(chatMessageSchema),
});

export const intentsResponseSchema = z.strictObject({
  intents: z.array(z.strictObject({ intentId: z.string(), status: intentStatusSchema })),
});

export const setPinRequestSchema = z.strictObject({
  password: z.string().min(1).max(128),
  pin: pinSchema,
});

export const registerDeviceRequestSchema = z.strictObject({ pin: pinSchema });

/** The secret is sent only this once. The phone keeps it behind a fingerprint or a face. */
export const registerDeviceResponseSchema = z.strictObject({
  deviceId: z.uuid(),
  secret: digestSchema,
});

export type ConfirmIntentRequest = z.infer<typeof confirmIntentRequestSchema>;
export type ConfirmIntentResponse = z.infer<typeof confirmIntentResponseSchema>;
export type ConfirmationProof = ConfirmIntentRequest['proof'];
export type IntentsResponse = z.infer<typeof intentsResponseSchema>;
export type RegisterDeviceResponse = z.infer<typeof registerDeviceResponseSchema>;
