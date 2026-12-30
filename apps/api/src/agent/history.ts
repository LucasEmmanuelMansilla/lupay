import type { ChatMessage, ChatPart } from '@lupay/contracts';
import { modelMessageSchema, type ModelMessage } from 'ai';
import { z } from 'zod';
import type { StoredMessage } from '../application/ports.ts';

const userContent = z.object({ text: z.string() });

const assistantContent = z.object({
  /** What the app shows. */
  parts: z.array(
    z.discriminatedUnion('type', [
      z.object({ type: z.literal('text'), text: z.string() }),
      z.object({ type: z.literal('data-block'), id: z.string(), data: z.unknown() }),
    ]),
  ),
  /**
   * What the model said and read, as text: JSON inside the database would change the order of the
   * keys, and the model rejects its own thinking when anything before it changed. Null leaves the
   * whole exchange out of what the model remembers.
   */
  model: z.string().nullable(),
});

const systemContent = z.object({ type: z.literal('alias_changed'), alias: z.string() });

const modelMessages = z.array(modelMessageSchema);

export const userMessage = (text: string): z.infer<typeof userContent> => ({ text });

export const assistantMessage = (
  parts: readonly ChatPart[],
  model: readonly ModelMessage[] | null,
): z.infer<typeof assistantContent> => ({
  parts: [...parts],
  model: model && JSON.stringify(model),
});

export function toChatMessages(rows: readonly StoredMessage[]): ChatMessage[] {
  return rows.flatMap(({ id, role, content }): ChatMessage[] => {
    switch (role) {
      case 'user': {
        const { text } = userContent.parse(content);
        return [{ id: id.toString(), role, parts: [{ type: 'text', text }] }];
      }
      case 'assistant':
        return [{ id: id.toString(), role, parts: assistantContent.parse(content).parts }];
      case 'system':
        return [];
    }
  });
}

const clock = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'full',
  timeStyle: 'short',
  timeZone: 'America/Argentina/Buenos_Aires',
});

function describeContext(at: number, aliases: readonly string[]): string {
  const alias = aliases.at(-1);
  const news = alias
    ? ` El alias de la cuenta cambió desde el mensaje anterior: ahora es ${alias}.`
    : '';
  return `Contexto de LuPay. Fecha y hora en Argentina: ${clock.format(at)}.${news}`;
}

/**
 * Rebuilds what the model saw, always the same way: each exchange only adds to the end. What
 * happened between two questions travels right after the second one, where the model accepts it.
 */
export function toModelMessages(rows: readonly StoredMessage[]): ModelMessage[] {
  const messages: ModelMessage[] = [];
  let news: string[] = [];
  let question: { readonly said: ModelMessage[]; readonly newsCount: number } | null = null;
  for (const { role, content, createdAt } of rows) {
    if (role === 'system') {
      news.push(systemContent.parse(content).alias);
    } else if (role === 'user') {
      const { text } = userContent.parse(content);
      question = {
        said: [
          { role: 'user', content: text },
          { role: 'system', content: describeContext(createdAt, news) },
        ],
        newsCount: news.length,
      };
    } else {
      const { model } = assistantContent.parse(content);
      if (model !== null && question) {
        messages.push(...question.said, ...modelMessages.parse(JSON.parse(model)));
        news = news.slice(question.newsCount);
      }
      question = null;
    }
  }
  return question ? [...messages, ...question.said] : messages;
}

/** How long the memory of the model is, in characters. */
export const memorySize = (rows: readonly StoredMessage[]) =>
  rows.reduce((total, { role, content }) => {
    const size = role === 'assistant' ? (assistantContent.parse(content).model?.length ?? 0) : 0;
    return total + size;
  }, 0);
