import { createAnthropic, type AnthropicLanguageModelOptions } from '@ai-sdk/anthropic';

/** Thousandths of a micro-dollar per token, so that every price is a whole number. */
const PRICES = {
  'claude-opus-5-6': { input: 4_000n, cacheRead: 200n, cacheWrite: 5_000n, output: 20_000n },
  'claude-sonnet-5-6': { input: 2_000n, cacheRead: 100n, cacheWrite: 2_500n, output: 10_000n },
} as const;

export type AnthropicModelId = keyof typeof PRICES;
export const ANTHROPIC_MODELS = [
  'claude-opus-5-6',
  'claude-sonnet-5-6',
] as const satisfies readonly AnthropicModelId[];

const CACHE = { type: 'ephemeral' } as const;

export function createAnthropicModel(options: {
  readonly apiKey: string;
  readonly modelId: AnthropicModelId;
}) {
  const prices = PRICES[options.modelId];
  return {
    model: createAnthropic({ apiKey: options.apiKey })(options.modelId),
    options: {
      anthropic: {
        effort: 'medium',
        // The history grows only at the end, so each turn reads the previous ones from the cache.
        cacheControl: CACHE,
        midConversationSystemMessages: true,
        // If the safety filter of the model stops an answer, the provider retries with another one.
        fallbacks: 'default',
      } satisfies AnthropicLanguageModelOptions,
    },
    instructionsOptions: { anthropic: { cacheControl: CACHE } },
    costMicros: (usage: {
      readonly inputTokens: bigint;
      readonly cachedInputTokens: bigint;
      readonly cacheWriteTokens: bigint;
      readonly outputTokens: bigint;
    }): bigint => {
      const { cachedInputTokens: read, cacheWriteTokens: written } = usage;
      const cost =
        (usage.inputTokens - read - written) * prices.input +
        read * prices.cacheRead +
        written * prices.cacheWrite +
        usage.outputTokens * prices.output;
      return (cost + 999n) / 1000n; // Rounded up: a budget must never count less.
    },
  };
}
