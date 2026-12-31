import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';

type CallOptions = Parameters<MockLanguageModelV4['doStream']>[0];
type StreamPart =
  Awaited<ReturnType<MockLanguageModelV4['doStream']>>['stream'] extends ReadableStream<infer Part>
    ? Part
    : never;

const CHUNK_DELAY_MS = 40;

/** "mandale 1.500,50 a tomas.rueda.norte": it needs the exact alias, CVU or CBU. */
const SEND = /(?:mand|envi|transfer|pas)\S*\s+\$?\s?([\d.]+(?:,\d{1,2})?)\s+a\s+([\w.-]{6,22})/i;
const CHANGE_ALIAS = /cambi\S*.*alias\s+(?:a|por)\s+([\w.-]+)/i;

/** "agregale 1.000 a user-julieta por una prueba". It needs the exact userId. */
const ADJUST =
  /(agreg|sac|quit)\S*\s+\$?\s?([\d.]+(?:,\d{1,2})?)\s+a\s+(user-[\w-]+)\s+por\s+(.+)/i;

const toDecimal = (amount: string) => amount.replaceAll('.', '').replace(',', '.');

/** Each role has its own tools, so only the rules of the session apply. */
const RULES: readonly {
  readonly asks: RegExp;
  readonly toolName: string;
  readonly input: (text: string) => object;
  readonly answer: string;
}[] = [
  {
    asks: ADJUST,
    toolName: 'adminPrepareBalanceAdjustment',
    input: (text) => {
      const [, verb = '', amount = '', userId = '', reason = ''] = ADJUST.exec(text) ?? [];
      const direction = verb.toLowerCase() === 'agreg' ? 'add' : 'remove';
      return { userId, direction, amount: toDecimal(amount), reason };
    },
    answer: 'Revisá los datos y confirmá en la tarjeta.',
  },
  {
    asks: /actividad|auditor/i,
    toolName: 'adminListActivity',
    input: () => ({ userId: null, limit: 10, before: null }),
    answer: 'Esto es lo último que se hizo en LuPay.',
  },
  {
    asks: /user-[\w-]+/i,
    toolName: 'adminGetUser',
    input: (text) => ({ userId: /user-[\w-]+/i.exec(text)?.[0] ?? '' }),
    answer: 'Así está su cuenta.',
  },
  {
    asks: /persona|busc/i,
    toolName: 'adminSearchUsers',
    input: (text) => {
      const query = /busc\S*\s+(?:a\s+)?(.{2,60})/i.exec(text)?.[1];
      return { query: query?.replace(/[?.]$/, '') ?? null, limit: 10, before: null };
    },
    answer: 'Esto es lo que encontré.',
  },
  {
    asks: SEND,
    toolName: 'prepareTransfer',
    input: (text) => {
      const [, amount = '', to = ''] = SEND.exec(text) ?? [];
      return {
        to,
        amount: toDecimal(amount),
        note: null,
        replaces: null,
      };
    },
    answer: 'Revisá los datos y confirmá en la tarjeta.',
  },
  {
    asks: CHANGE_ALIAS,
    toolName: 'prepareAliasChange',
    input: (text) => ({ alias: CHANGE_ALIAS.exec(text)?.[1] ?? '' }),
    answer: 'Revisá el alias nuevo y confirmá en la tarjeta.',
  },
  {
    asks: /actividad|qui[eé]n (?:cambi|toc)/i,
    toolName: 'listActivity',
    input: () => ({ limit: 10, before: null }),
    answer: 'Esto es lo que se hizo en tu cuenta.',
  },
  {
    asks: /l[ií]mite/i,
    toolName: 'getLimits',
    input: () => ({}),
    answer: 'Estos son tus límites para enviar dinero.',
  },
  {
    asks: /factura|servicio|vence|debo/i,
    toolName: 'listBills',
    input: () => ({}),
    answer: 'Estas son tus facturas. Las vencidas ya tienen el recargo.',
  },
  {
    asks: /movimiento|gast|envi[eé]|recib/i,
    toolName: 'listMovements',
    input: () => ({ limit: 10, before: null }),
    answer: 'Estos son tus últimos movimientos.',
  },
  {
    asks: /cvu|cbu|alias|cuenta/i,
    toolName: 'getAccountData',
    input: () => ({}),
    answer: 'Con estos datos te pueden enviar dinero.',
  },
  {
    asks: /saldo|plata|dinero|tengo/i,
    toolName: 'getBalance',
    input: () => ({}),
    answer: 'Ese es tu saldo en este momento.',
  },
  {
    asks: /qui[eé]n es|busc/i,
    toolName: 'searchRecipient',
    input: (text) => ({
      query: text.replace(/.*(?:qui[eé]n es|busc\S*)\s+(?:a\s+)?/i, '').replace(/[?.]/g, ''),
    }),
    answer: 'Esto es lo que encontré.',
  },
];

const UNKNOWN =
  'Soy un modelo de prueba y solo entiendo pedidos simples: saldo, movimientos, facturas, límites, actividad, los datos de tu cuenta, enviar a un alias o cambiar el tuyo.';

function lastQuestion(prompt: CallOptions['prompt']) {
  const index = prompt.findLastIndex(({ role }) => role === 'user');
  const message = prompt[index];
  const text =
    message?.role === 'user'
      ? message.content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join(' ')
      : '';
  return { text, hasResult: prompt.slice(index).some(({ role }) => role === 'tool') };
}

function finish(reason: 'stop' | 'tool-calls'): StreamPart {
  return {
    type: 'finish',
    finishReason: { unified: reason, raw: undefined },
    usage: {
      inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 0, text: 0, reasoning: 0 },
    },
  };
}

/** Fixed rules in place of a model: to develop and to try the app without a key and at no cost. */
export function createScriptedModel() {
  let calls = 0;
  const doStream = ({ prompt, tools = [] }: CallOptions) => {
    const { text, hasResult } = lastQuestion(prompt);
    const rule = RULES.find(
      ({ asks, toolName }) => asks.test(text) && tools.some(({ name }) => name === toolName),
    );
    calls += 1;
    const chunks: StreamPart[] =
      rule && !hasResult
        ? [
            {
              type: 'tool-call',
              toolCallId: `scripted-${String(calls)}`,
              toolName: rule.toolName,
              input: JSON.stringify(rule.input(text)),
            },
            finish('tool-calls'),
          ]
        : [
            { type: 'text-start', id: 'text' },
            ...(rule?.answer ?? UNKNOWN)
              .split(/(?<= )/)
              .map((delta): StreamPart => ({ type: 'text-delta', id: 'text', delta })),
            { type: 'text-end', id: 'text' },
            finish('stop'),
          ];
    return Promise.resolve({
      stream: simulateReadableStream({ chunks, chunkDelayInMs: CHUNK_DELAY_MS }),
    });
  };
  return {
    model: new MockLanguageModelV4({ provider: 'lupay', modelId: 'scripted', doStream }),
    options: {},
    instructionsOptions: {},
    costMicros: () => 0n,
  };
}
