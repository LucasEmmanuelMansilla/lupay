import {
  uiBlockSchema,
  type ChatMessage,
  type ChatPart,
  type IntentsResponse,
} from '@lupay/contracts';
import { modelMessageSchema, type ModelMessage } from 'ai';
import { z } from 'zod';
import type { Outcome } from '../application/confirm-intent.ts';
import type { StoredMessage } from '../application/ports.ts';
import type { BlockPresenter } from './blocks.ts';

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

/** What happened outside the conversation. The model learns about it with the next question. */
const systemContent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('alias_changed'), alias: z.string() }),
  z.object({
    type: z.literal('intent_outcome'),
    intentId: z.string(),
    status: z.enum(['settled', 'failed', 'cancelled']),
    /** Why it failed. */
    code: z.string().nullable(),
    /** What the app shows: the receipt or the problem. */
    block: z.object({ id: z.string(), data: z.unknown() }).nullable(),
  }),
]);

type News = z.infer<typeof systemContent>;

const modelMessages = z.array(modelMessageSchema);

export const userMessage = (text: string): z.infer<typeof userContent> => ({ text });

export const assistantMessage = (
  parts: readonly ChatPart[],
  model: readonly ModelMessage[] | null,
): z.infer<typeof assistantContent> => ({
  parts: [...parts],
  model: model && JSON.stringify(model),
});

/** How an operation ended, as data of the server and never as something the model said. */
export function outcomeMessage(outcome: Outcome, present: BlockPresenter): News {
  const { intentId, status } = outcome;
  const describe = () => {
    switch (outcome.status) {
      case 'settled':
        return { code: null, shown: present.receipt(outcome) };
      case 'failed':
        return { code: outcome.error.code, shown: present.problem(outcome.error) };
      case 'cancelled':
        return { code: null, shown: null };
    }
  };
  const { code, shown } = describe();
  return {
    type: 'intent_outcome',
    intentId,
    status,
    code,
    block: shown && { id: shown.id, data: shown },
  };
}

function toOutcome({ id, content }: StoredMessage): ChatMessage[] {
  const news = systemContent.parse(content);
  return news.type === 'intent_outcome' && news.block
    ? [{ id: id.toString(), role: 'assistant', parts: [{ type: 'data-block', ...news.block }] }]
    : [];
}

export function toChatMessages(rows: readonly StoredMessage[]): ChatMessage[] {
  const shown: ChatMessage[] = [];
  let isAnswering = false;
  /** Someone may confirm while the agent is still writing. The receipt goes after the card. */
  let waiting: ChatMessage[] = [];
  const showWaiting = () => {
    shown.push(...waiting);
    waiting = [];
  };
  for (const row of rows) {
    const id = row.id.toString();
    switch (row.role) {
      case 'user': {
        showWaiting();
        const { text } = userContent.parse(row.content);
        shown.push({ id, role: row.role, parts: [{ type: 'text', text }] });
        isAnswering = true;
        break;
      }
      case 'assistant':
        shown.push({ id, role: row.role, parts: assistantContent.parse(row.content).parts });
        showWaiting();
        isAnswering = false;
        break;
      case 'system':
        (isAnswering ? waiting : shown).push(...toOutcome(row));
        break;
    }
  }
  showWaiting();
  return shown;
}

/** The cards were saved when they were waiting. This says how each one is now. */
export function withCurrentStatus(
  messages: readonly ChatMessage[],
  intents: IntentsResponse['intents'],
): ChatMessage[] {
  const statuses = new Map(intents.map(({ intentId, status }) => [intentId, status]));
  const update = (part: ChatPart): ChatPart => {
    const block = part.type === 'data-block' ? uiBlockSchema.safeParse(part.data) : null;
    if (
      part.type !== 'data-block' ||
      !block?.success ||
      block.data.type !== 'intent_confirmation'
    ) {
      return part;
    }
    const { data } = block.data;
    const status = statuses.get(data.intentId) ?? 'expired';
    return { ...part, data: { ...block.data, data: { ...data, status } } };
  };
  return messages.map((message) => ({ ...message, parts: message.parts.map(update) }));
}

const clock = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'full',
  timeStyle: 'short',
  timeZone: 'America/Argentina/Buenos_Aires',
});

function describeOutcome({ intentId, status, code }: Extract<News, { type: 'intent_outcome' }>) {
  switch (status) {
    case 'settled':
      return ` La persona confirmó la operación ${intentId} y ya se hizo.`;
    case 'failed':
      return ` La persona confirmó la operación ${intentId}, pero no se pudo hacer: ${String(code)}.`;
    case 'cancelled':
      return ` La persona canceló la operación ${intentId}.`;
  }
}

/** Never change the text of what already exists: the model saw it, and its memory only grows. */
function describeContext(at: number, news: readonly News[]): string {
  const alias = news.findLast((item) => item.type === 'alias_changed')?.alias;
  const aliasNews = alias
    ? ` El alias de la cuenta cambió desde el mensaje anterior: ahora es ${alias}.`
    : '';
  const outcomes = news.flatMap((item) =>
    item.type === 'intent_outcome' ? [describeOutcome(item)] : [],
  );
  return `Contexto de LuPay. Fecha y hora en Argentina: ${clock.format(at)}.${aliasNews}${outcomes.join('')}`;
}

/**
 * Rebuilds what the model saw, always the same way: each exchange only adds to the end. What
 * happened between two questions travels right after the second one, where the model accepts it.
 */
export function toModelMessages(rows: readonly StoredMessage[]): ModelMessage[] {
  const messages: ModelMessage[] = [];
  let news: News[] = [];
  let question: { readonly said: ModelMessage[]; readonly newsCount: number } | null = null;
  for (const { role, content, createdAt } of rows) {
    if (role === 'system') {
      news.push(systemContent.parse(content));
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
