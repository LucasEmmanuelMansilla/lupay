import type { ChatPart, ChatProgress } from '@lupay/contracts';
import {
  isStepCount,
  ToolLoopAgent,
  type LanguageModelUsage,
  type ModelMessage,
  type UIMessageChunk,
} from 'ai';
import type { AgentUsage } from '../application/ports.ts';
import type { AgentModel } from './agent-model.ts';
import type { BlockPresenter } from './blocks.ts';
import type { createAdminTools } from './admin-tools.ts';
import { progressOf } from './progress.ts';
import type { createTools } from './tools.ts';

export type ChatChunk = UIMessageChunk<never, { block: unknown; progress: ChatProgress }>;

const MAX_STEPS = 8;
/** Thinking counts too. An answer is one or two sentences, so this is only a ceiling. */
const MAX_OUTPUT_TOKENS = 8_000;
const TIMEOUT = { totalMs: 90_000, stepMs: 45_000, toolMs: 10_000 };
const CHARACTERS_PER_TOKEN = 3;
const UNFINISHED_OUTPUT_TOKENS = 500;
/** Control and invisible characters, except the line break. */
const UNSAFE = /(?!\n)[\p{Cc}\p{Cf}]/gu;

type Ending = 'complete' | 'incomplete' | 'declined' | 'failed' | 'stopped';

export type TurnResult = {
  readonly parts: readonly ChatPart[];
  /** What the model must remember. Null when the exchange leaves nothing useful behind. */
  readonly memory: readonly ModelMessage[] | null;
  readonly usage: AgentUsage;
  readonly ending: Ending;
  readonly steps: number;
};

type TurnOptions = {
  readonly agentModel: AgentModel;
  readonly messages: ModelMessage[];
  /** The ones of the role of the session. The other ones are not even mentioned to the model. */
  readonly instructions: string;
  readonly tools: Partial<ReturnType<typeof createTools> & ReturnType<typeof createAdminTools>>;
  readonly present: BlockPresenter;
  readonly write: (chunk: ChatChunk) => void;
  /** The person stopped the answer or left. */
  readonly signal: AbortSignal;
  /** What this answer may still cost. It ends at the first step that reaches it. */
  readonly remainingMicros: bigint;
  readonly reportFailure: (error: unknown) => void;
};

const NOTICES: Readonly<Partial<Record<Ending, string>>> = {
  incomplete: 'AGENT_INCOMPLETE',
  declined: 'AGENT_DECLINED',
  failed: 'AGENT_UNAVAILABLE',
};

function createMeter({ costMicros }: AgentModel, instructions: string) {
  const total = { inputTokens: 0n, cachedInputTokens: 0n, outputTokens: 0n, costMicros: 0n };
  const toUsage = ({ inputTokens, inputTokenDetails, outputTokens }: LanguageModelUsage) => ({
    inputTokens: BigInt(inputTokens ?? 0),
    cachedInputTokens: BigInt(inputTokenDetails.cacheReadTokens ?? 0),
    cacheWriteTokens: BigInt(inputTokenDetails.cacheWriteTokens ?? 0),
    outputTokens: BigInt(outputTokens ?? 0),
  });
  const add = (usage: ReturnType<typeof toUsage>) => {
    total.inputTokens += usage.inputTokens;
    total.cachedInputTokens += usage.cachedInputTokens;
    total.outputTokens += usage.outputTokens;
    total.costMicros += costMicros(usage);
  };
  return {
    total,
    costOf: (usage: LanguageModelUsage) => costMicros(toUsage(usage)),
    step: (usage: LanguageModelUsage) => {
      add(toUsage(usage));
    },
    /** A step that was cut is charged as well, but nobody says how much: this is an estimate. */
    unfinishedStep: (messages: readonly ModelMessage[]) => {
      const size = instructions.length + JSON.stringify(messages).length;
      add({
        inputTokens: BigInt(Math.ceil(size / CHARACTERS_PER_TOKEN)),
        cachedInputTokens: 0n,
        cacheWriteTokens: 0n,
        outputTokens: BigInt(UNFINISHED_OUTPUT_TOKENS),
      });
    },
  };
}

/** The parts of the message as the app sees them, saved while they are sent. */
function createTranscript(write: (chunk: ChatChunk) => void) {
  let parts: ChatPart[] = [];
  let openText: { type: 'text'; text: string } | null = null;
  return {
    get parts(): readonly ChatPart[] {
      return parts.filter((part) => part.type !== 'text' || part.text.trim() !== '');
    },
    /** What was said since the last step that ended. */
    unfinishedText: () => openText?.text.trim() ?? '',
    startText: (id: string) => {
      openText = { type: 'text', text: '' };
      parts.push(openText);
      write({ type: 'text-start', id });
    },
    addText: (id: string, text: string) => {
      const delta = text.replaceAll(UNSAFE, '');
      if (openText && delta !== '') {
        openText.text += delta;
        write({ type: 'text-delta', id, delta });
      }
    },
    endText: (id: string) => {
      write({ type: 'text-end', id });
    },
    endStep: () => {
      openText = null;
    },
    addBlock: (id: string, data: unknown) => {
      parts.push({ type: 'data-block', id, data });
      write({ type: 'data-block', id, data });
    },
    /** Takes back everything: the app removes it too. */
    discard: () => {
      parts = [];
      openText = null;
      write({ type: 'reset-step' });
    },
  };
}

type Transcript = ReturnType<typeof createTranscript>;

/** One pass of the loop: the model and its tools, until it answers or something stops it. */
async function runLoop(
  options: TurnOptions,
  transcript: Transcript,
  meter: ReturnType<typeof createMeter>,
) {
  const { agentModel, messages, instructions, tools, write, signal } = options;
  const memory: ModelMessage[] = [];
  let ending: Ending = 'failed';
  let isRejectedOutput = false;
  let isStepOpen = false;
  let steps = 0;
  const costBefore = meter.total.costMicros; // Of the answer that was thrown away, if there was one.
  const agent = new ToolLoopAgent({
    model: agentModel.model,
    instructions: {
      role: 'system',
      content: instructions,
      providerOptions: agentModel.instructionsOptions,
    },
    // Only this server writes system messages: the history never comes from the app (INV-8).
    allowSystemInMessages: true,
    tools,
    stopWhen: [
      isStepCount(MAX_STEPS),
      ({ steps: done }) =>
        done.reduce((sum, { usage }) => sum + meter.costOf(usage), costBefore) >=
        options.remainingMicros,
    ],
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    providerOptions: agentModel.options,
    onStepEnd: ({ response }) => {
      memory.push(...response.messages);
    },
    // Without this, the SDK prints the error, and the error carries the whole conversation.
    onError: () => undefined,
  });
  try {
    const { stream } = await agent.stream({ messages, abortSignal: signal, timeout: TIMEOUT });
    for await (const part of stream) {
      switch (part.type) {
        case 'start-step':
          isStepOpen = true;
          steps += 1;
          break;
        case 'text-start':
          transcript.startText(`${String(steps)}-${part.id}`);
          break;
        case 'text-delta':
          transcript.addText(`${String(steps)}-${part.id}`, part.text);
          break;
        case 'text-end':
          transcript.endText(`${String(steps)}-${part.id}`);
          break;
        case 'tool-call':
          if (!part.dynamic) {
            const data = progressOf(part.toolName, part.input);
            write({ type: 'data-progress', data, transient: true });
          }
          break;
        case 'tool-result':
          if (!part.dynamic && part.output.block) {
            transcript.addBlock(part.toolCallId, part.output.block);
          }
          break;
        case 'finish-step':
          isStepOpen = false;
          transcript.endStep();
          meter.step(part.usage);
          break;
        case 'finish':
          isRejectedOutput = part.rawFinishReason === 'schema_enforcement_failed';
          ending = endingOf(part.finishReason);
          break;
        case 'error':
          options.reportFailure(part.error);
          break;
        default:
          break; // Thinking, inputs of tools and the rest stay on the server.
      }
    }
  } catch (error) {
    options.reportFailure(error);
  }
  if (isStepOpen) {
    meter.unfinishedStep([...messages, ...memory]);
  }
  return {
    memory,
    ending: signal.aborted ? ('stopped' as const) : ending,
    isRejectedOutput,
    steps,
  };
}

function endingOf(finishReason: string): Ending {
  switch (finishReason) {
    case 'stop':
      return 'complete';
    case 'content-filter':
      return 'declined';
    case 'length':
    case 'tool-calls': // It still wanted to go on after the last step allowed.
      return 'incomplete';
    default:
      return 'failed';
  }
}

/** The model rejects a history where a call to a tool has no result. */
function hasEveryResult(messages: readonly ModelMessage[]): boolean {
  const ids = (type: 'tool-call' | 'tool-result') =>
    messages.flatMap(({ content }) =>
      typeof content === 'string'
        ? []
        : content.flatMap((part) => (part.type === type ? [part.toolCallId] : [])),
    );
  const results = new Set(ids('tool-result'));
  return ids('tool-call').every((id) => results.has(id));
}

export async function runTurn(options: TurnOptions): Promise<TurnResult> {
  const { present, write } = options;
  const transcript = createTranscript(write);
  const meter = createMeter(options.agentModel, options.instructions);
  write({ type: 'start-step' });
  let pass = await runLoop(options, transcript, meter);
  if (pass.isRejectedOutput && pass.ending !== 'stopped') {
    // What did not follow the schema is thrown away. Repeating is safe: the tools read or prepare,
    // and preparing the same again replaces what was waiting.
    transcript.discard();
    const first = pass;
    pass = await runLoop(options, transcript, meter);
    pass.steps += first.steps;
  }
  const { ending, steps } = pass;
  const memory: ModelMessage[] = [...pass.memory];
  if (ending === 'declined') {
    // Keeping it would make the model decline every message that follows.
    transcript.discard();
    memory.length = 0;
  } else {
    const unfinished = transcript.unfinishedText();
    if (unfinished !== '') {
      memory.push({ role: 'assistant', content: unfinished });
    }
  }
  const notice = NOTICES[ending];
  if (notice) {
    const block = present.error(notice);
    transcript.addBlock(block.id, block);
  }
  write({ type: 'finish-step' });
  return {
    parts: transcript.parts,
    memory: memory.length > 0 && hasEveryResult(memory) ? memory : null,
    usage: meter.total,
    ending,
    steps,
  };
}
