import type {
  ChatMessage,
  ChatRequest,
  ConversationResponse,
  Shortcut,
  ShortcutRequest,
} from '@lupay/contracts';
import { err, ok, type Result } from '@lupay/domain';
import { createUIMessageStreamResponse, type ModelMessage } from 'ai';
import type { Actor, StoredMessage } from '../application/ports.ts';
import type { Session } from '../application/session.ts';
import type { UseCases } from '../application/use-cases.ts';
import { presentIntents } from '../presentation/wallet.ts';
import type { AgentModel } from './agent-model.ts';
import { createBlockPresenter } from './blocks.ts';
import { createFinder, type Finder, type Finding, type ToolName } from './findings.ts';
import {
  assistantMessage,
  memorySize,
  toChatMessages,
  toModelMessages,
  userMessage,
  withCurrentStatus,
} from './history.ts';
import { runTurn, type ChatChunk, type TurnResult } from './run-turn.ts';
import { mentionsSecret } from './secrets.ts';
import { createTools } from './tools.ts';
import { createTurnLock } from './turn-lock.ts';

const MAX_MEMORY_CHARACTERS = 200_000;
const SECRET_REMOVED = '[Mensaje borrado: tenía una clave o un código]';
const SECRET_WARNING =
  'Borré tu mensaje porque parecía tener una clave o un código. No lo escribas acá ni se lo pases a nadie: LuPay nunca te lo va a pedir por el chat.';

type AssistantDependencies = {
  readonly useCases: Pick<UseCases, 'queries' | 'conversations' | 'intents'>;
  /** Null when the server runs without a model: the shortcuts still work. */
  readonly agentModel: AgentModel | null;
  readonly budget: { readonly personMicros: bigint; readonly everyoneMicros: bigint };
  readonly allowSearch: (userId: string) => boolean;
  readonly newId: () => string;
  readonly now: () => number;
  readonly log: {
    readonly turn: (entry: {
      readonly ending: TurnResult['ending'];
      readonly steps: number;
      readonly durationMs: number;
      readonly inputTokens: number;
      readonly cachedInputTokens: number;
      readonly outputTokens: number;
      readonly costMicros: number;
    }) => void;
    readonly failure: (error: unknown) => void;
  };
};

type Failure = { readonly code: string };

type ShortcutPlan = {
  /** What the person would have written. */
  readonly text: string;
  readonly toolName: ToolName;
  readonly input: object;
  readonly find: (finder: Finder) => Promise<Finding>;
};

const FIRST_PAGE = { limit: 10, before: null };

const SHORTCUTS: Readonly<Record<Shortcut, ShortcutPlan>> = {
  balance: {
    text: 'Mostrame mi saldo',
    toolName: 'getBalance',
    input: {},
    find: (finder) => finder.getBalance(),
  },
  movements: {
    text: 'Mostrame mis movimientos',
    toolName: 'listMovements',
    input: FIRST_PAGE,
    find: (finder) => finder.listMovements(FIRST_PAGE),
  },
  bills: {
    text: 'Mostrame mis facturas',
    toolName: 'listBills',
    input: {},
    find: (finder) => finder.listBills(),
  },
  account: {
    text: 'Mostrame los datos de mi cuenta',
    toolName: 'getAccountData',
    input: {},
    find: (finder) => finder.getAccountData(),
  },
  limits: {
    text: 'Mostrame mis límites',
    toolName: 'getLimits',
    input: {},
    find: (finder) => finder.getLimits(),
  },
};

const actorOf = ({ userId }: Session): Actor => ({ userId, channel: 'agent' });

/** The conversation of a person with the agent, and the shortcuts that do not need it. */
export function createAssistant(deps: AssistantDependencies) {
  const { agentModel, budget, newId, now, log } = deps;
  const { conversations, queries, intents } = deps.useCases;
  const present = createBlockPresenter({ newId, now });
  const lock = createTurnLock();

  const finderFor = (actor: Actor, conversationId: string) =>
    createFinder(
      {
        queries,
        prepare: intents.prepare,
        present,
        allowSearch: deps.allowSearch,
        reportFailure: log.failure,
      },
      { actor, conversationId },
    );

  async function save(
    actor: Actor,
    conversationId: string,
    role: 'user' | 'assistant',
    content: unknown,
  ): Promise<StoredMessage> {
    const saved = await conversations.save(actor, { conversationId, role, content });
    if (!saved.ok) {
      throw new Error('The conversation disappeared while it was being used');
    }
    return saved.value;
  }

  /** What stops an answer before it starts. */
  async function checkBudget(actor: Actor): Promise<Failure | null> {
    const spent = await conversations.getCostToday(actor);
    return spent.own >= budget.personMicros || spent.everyone >= budget.everyoneMicros
      ? { code: 'AGENT_QUOTA_EXCEEDED' }
      : null;
  }

  async function answer(
    actor: Actor,
    conversationId: string,
    model: AgentModel,
    messages: ModelMessage[],
    write: (chunk: ChatChunk) => void,
    signal: AbortSignal,
  ): Promise<void> {
    const startedAt = now();
    const result = await runTurn({
      agentModel: model,
      messages,
      tools: createTools(finderFor(actor, conversationId)),
      present,
      write,
      signal,
      reportFailure: log.failure,
    });
    await conversations.recordUsage(actor, result.usage);
    await save(actor, conversationId, 'assistant', assistantMessage(result.parts, result.memory));
    const { usage, ending, steps } = result;
    log.turn({
      ending,
      steps,
      durationMs: now() - startedAt,
      inputTokens: Number(usage.inputTokens),
      cachedInputTokens: Number(usage.cachedInputTokens),
      outputTokens: Number(usage.outputTokens),
      costMicros: Number(usage.costMicros),
    });
  }

  /**
   * Sends the message as it is produced. The work goes on until it is saved, even when nobody is
   * reading anymore.
   */
  function streamMessage(
    work: (write: (chunk: ChatChunk) => void, signal: AbortSignal) => Promise<void>,
    signal: AbortSignal,
    onEnd: () => void,
  ): Response {
    const stopped = new AbortController();
    const stream = new ReadableStream<ChatChunk>({
      start(controller) {
        const write = (chunk: ChatChunk) => {
          if (!stopped.signal.aborted) {
            controller.enqueue(chunk);
          }
        };
        const run = async () => {
          try {
            write({ type: 'start', messageId: newId() });
            await work(write, AbortSignal.any([signal, stopped.signal]));
            write({ type: 'finish' });
          } catch (error) {
            log.failure(error);
            write({ type: 'error', errorText: 'INTERNAL_ERROR' });
          } finally {
            onEnd();
            if (!stopped.signal.aborted) {
              controller.close();
            }
          }
        };
        void run();
      },
      cancel() {
        stopped.abort();
      },
    });
    return createUIMessageStreamResponse({ stream });
  }

  return {
    async start(session: Session): Promise<ConversationResponse> {
      return { conversationId: await conversations.start(actorOf(session)), messages: [] };
    },

    async latest(session: Session): Promise<Result<ConversationResponse, Failure>> {
      const actor = actorOf(session);
      const conversationId = await conversations.findLatest(actor);
      if (conversationId === null) {
        return err({ code: 'CONVERSATION_NOT_FOUND' });
      }
      const rows = await conversations.read(actor, { conversationId });
      if (!rows.ok) {
        return rows;
      }
      const states = await intents.list(actor, { conversationId });
      if (!states.ok) {
        return states;
      }
      const messages = withCurrentStatus(toChatMessages(rows.value), presentIntents(states.value));
      return ok({ conversationId, messages });
    },

    /** Answers a message. The signal ends when the person stops the answer or leaves. */
    async reply(
      session: Session,
      request: ChatRequest,
      signal: AbortSignal,
    ): Promise<Result<Response, Failure>> {
      const actor = actorOf(session);
      const { conversationId } = request;
      const text = request.text.normalize('NFC').replaceAll(/(?!\n)[\p{Cc}\p{Cf}]/gu, '');
      const before = await conversations.read(actor, { conversationId });
      if (!before.ok) {
        return before;
      }
      if (!agentModel) {
        return err({ code: 'AGENT_UNAVAILABLE' });
      }
      if (memorySize(before.value) > MAX_MEMORY_CHARACTERS) {
        return err({ code: 'CONVERSATION_FULL' });
      }
      const leave = await lock.enter(actor.userId);
      if (!leave) {
        return err({ code: 'AGENT_BUSY' });
      }
      try {
        if (mentionsSecret(text)) {
          await save(actor, conversationId, 'user', userMessage(SECRET_REMOVED));
          return ok(
            streamMessage(
              async (write) => {
                const parts = [{ type: 'text' as const, text: SECRET_WARNING }];
                await save(actor, conversationId, 'assistant', assistantMessage(parts, null));
                write({ type: 'text-start', id: 'warning' });
                write({ type: 'text-delta', id: 'warning', delta: SECRET_WARNING });
                write({ type: 'text-end', id: 'warning' });
              },
              signal,
              leave,
            ),
          );
        }
        const overBudget = await checkBudget(actor);
        if (overBudget) {
          leave();
          return err(overBudget);
        }
        const question = await save(actor, conversationId, 'user', userMessage(text));
        const rows = await conversations.read(actor, { conversationId });
        // Whatever arrives after the question waits for the next one.
        const known = rows.ok ? rows.value.filter(({ id }) => id <= question.id) : [];
        const messages = toModelMessages(known);
        return ok(
          streamMessage(
            (write, ended) => answer(actor, conversationId, agentModel, messages, write, ended),
            signal,
            leave,
          ),
        );
      } catch (error) {
        leave();
        throw error;
      }
    },

    /** The same answer the agent would give, without the model. The model remembers it as its own. */
    async runShortcut(
      session: Session,
      { conversationId, shortcut }: ShortcutRequest,
    ): Promise<Result<ChatMessage[], Failure>> {
      const actor = actorOf(session);
      const own = await conversations.read(actor, { conversationId });
      if (!own.ok) {
        return own;
      }
      if (memorySize(own.value) > MAX_MEMORY_CHARACTERS) {
        return err({ code: 'CONVERSATION_FULL' });
      }
      const leave = await lock.enter(actor.userId);
      if (!leave) {
        return err({ code: 'AGENT_BUSY' });
      }
      try {
        const { text, toolName, input, find } = SHORTCUTS[shortcut];
        const { block, forModel } = await find(finderFor(actor, conversationId));
        const shown = block ?? present.error('INTERNAL_ERROR');
        const call = { toolCallId: `shortcut_${newId().replaceAll('-', '')}`, toolName };
        const memory: ModelMessage[] = [
          { role: 'assistant', content: [{ type: 'tool-call', ...call, input }] },
          {
            role: 'tool',
            content: [{ type: 'tool-result', ...call, output: { type: 'json', value: forModel } }],
          },
        ];
        const question = await save(actor, conversationId, 'user', userMessage(text));
        const reply = await save(
          actor,
          conversationId,
          'assistant',
          assistantMessage([{ type: 'data-block', id: shown.id, data: shown }], memory),
        );
        return ok(toChatMessages([question, reply]));
      } finally {
        leave();
      }
    },
  };
}
