import type {
  ChatMessage,
  ChatRequest,
  ConversationResponse,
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
import { createAdminFinder } from './admin-findings.ts';
import { ADMIN_INSTRUCTIONS } from './admin-instructions.ts';
import { createAdminTools } from './admin-tools.ts';
import { createFinder } from './findings.ts';
import {
  assistantMessage,
  memorySize,
  toChatMessages,
  toModelMessages,
  userMessage,
  withCurrentStatus,
} from './history.ts';
import { INSTRUCTIONS } from './instructions.ts';
import { planAdminShortcut, planShortcut } from './shortcuts.ts';
import { runTurn, type ChatChunk, type TurnResult } from './run-turn.ts';
import { mentionsSecret } from './secrets.ts';
import { createTools } from './tools.ts';
import { createTurnLock } from './turn-lock.ts';

const MAX_MEMORY_CHARACTERS = 200_000;
const SECRET_REMOVED = '[Mensaje borrado: tenía una clave o un código]';
const SECRET_WARNING =
  'Borré tu mensaje porque parecía tener una clave o un código. No lo escribas acá ni se lo pases a nadie: LuPay nunca te lo va a pedir por el chat.';

type AssistantDependencies = {
  readonly useCases: Pick<UseCases, 'queries' | 'adminQueries' | 'conversations' | 'intents'>;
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

const actorOf = ({ userId }: Session): Actor => ({ userId, channel: 'agent' });

/** The conversation of a person with the agent, and the shortcuts that do not need it. */
export function createAssistant(deps: AssistantDependencies) {
  const { agentModel, budget, newId, now, log } = deps;
  const { conversations, queries, adminQueries, intents } = deps.useCases;
  const present = createBlockPresenter({ newId, now });
  const lock = createTurnLock();

  /** What this session can ask for. It depends only on its role, which the server knows. */
  function kitFor({ role }: Session, actor: Actor, conversationId: string) {
    const common = { prepare: intents.prepare, present, reportFailure: log.failure };
    const context = { actor, conversationId };
    if (role === 'superuser') {
      const finder = createAdminFinder({ ...common, queries: adminQueries }, context);
      return {
        instructions: ADMIN_INSTRUCTIONS,
        tools: createAdminTools(finder),
        plan: (request: ShortcutRequest) => planAdminShortcut(finder, request),
      };
    }
    const { allowSearch } = deps;
    const finder = createFinder({ ...common, queries, allowSearch }, context);
    return {
      instructions: INSTRUCTIONS,
      tools: createTools(finder),
      plan: (request: ShortcutRequest) => planShortcut(finder, request),
    };
  }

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

  /** How much the next answer may cost: what is left of the person or of everyone, the least. */
  async function remainingBudget(actor: Actor): Promise<bigint> {
    const spent = await conversations.getCostToday(actor);
    const own = budget.personMicros - spent.own;
    const everyone = budget.everyoneMicros - spent.everyone;
    return own < everyone ? own : everyone;
  }

  async function answer(
    session: Session,
    conversationId: string,
    model: AgentModel,
    messages: ModelMessage[],
    remainingMicros: bigint,
    write: (chunk: ChatChunk) => void,
    signal: AbortSignal,
  ): Promise<void> {
    const actor = actorOf(session);
    const { instructions, tools } = kitFor(session, actor, conversationId);
    const startedAt = now();
    const result = await runTurn({
      agentModel: model,
      messages,
      instructions,
      tools,
      present,
      write,
      signal,
      remainingMicros,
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
        const remaining = await remainingBudget(actor);
        if (remaining <= 0n) {
          leave();
          return err({ code: 'AGENT_QUOTA_EXCEEDED' });
        }
        const question = await save(actor, conversationId, 'user', userMessage(text));
        const rows = await conversations.read(actor, { conversationId });
        // Whatever arrives after the question waits for the next one.
        const known = rows.ok ? rows.value.filter(({ id }) => id <= question.id) : [];
        const messages = toModelMessages(known);
        return ok(
          streamMessage(
            (write, ended) =>
              answer(session, conversationId, agentModel, messages, remaining, write, ended),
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
      request: ShortcutRequest,
    ): Promise<Result<ChatMessage[], Failure>> {
      const actor = actorOf(session);
      const { conversationId } = request;
      const plan = kitFor(session, actor, conversationId).plan(request);
      if (!plan) {
        return err({ code: 'INVALID_REQUEST' }); // It is of the other role, or something is missing.
      }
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
        const { text, toolName, input, find } = plan;
        const { block, forModel } = await find();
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
