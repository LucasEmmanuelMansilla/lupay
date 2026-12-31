import { z } from 'zod';
import type { BlockType } from './blocks.ts';
import { shortcutSchema, shortcutSubjectSchema } from './common.ts';

export { shortcutSchema };

export const MAX_MESSAGE_LENGTH = 1000;

/**
 * Only the last message. The history lives on the server, so a request that brings its own, or
 * the result of a tool, is rejected (INV-8).
 */
export const chatRequestSchema = z.strictObject({
  conversationId: z.uuid(),
  text: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
});

export const shortcutRequestSchema = shortcutSubjectSchema.extend({
  conversationId: z.uuid(),
  shortcut: shortcutSchema,
});

const partSchema = z.discriminatedUnion('type', [
  /** Plain text. It may come from the model: never read it as markup nor open its links. */
  z.strictObject({ type: z.literal('text'), text: z.string() }),
  /** A block. The app checks it when it draws it, because it may be older than the app. */
  z.strictObject({ type: z.literal('data-block'), id: z.string(), data: z.unknown() }),
]);

export const chatMessageSchema = z.strictObject({
  id: z.string(),
  role: z.enum(['user', 'assistant']),
  parts: z.array(partSchema),
});

export const conversationResponseSchema = z.strictObject({
  conversationId: z.uuid(),
  messages: z.array(chatMessageSchema),
});

export const shortcutResponseSchema = z.strictObject({ messages: z.array(chatMessageSchema) });

/** What the agent is doing right now. It is shown and forgotten: it is not part of the message. */
export type ChatProgress = {
  readonly type: BlockType;
  /** Who or what is being searched, as the person said it. */
  readonly subject: string | null;
};

export type ChatMessage = z.infer<typeof chatMessageSchema>;
export type ChatPart = z.infer<typeof partSchema>;
export type ChatRequest = z.infer<typeof chatRequestSchema>;
export type ConversationResponse = z.infer<typeof conversationResponseSchema>;
export type { Shortcut, ShortcutSubject } from './common.ts';
export type ShortcutRequest = z.infer<typeof shortcutRequestSchema>;
export type ShortcutResponse = z.infer<typeof shortcutResponseSchema>;
