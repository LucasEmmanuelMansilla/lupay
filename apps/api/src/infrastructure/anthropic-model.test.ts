import { expect, it } from 'vitest';
import { createAnthropicModel } from './anthropic-model.ts';

const { costMicros } = createAnthropicModel({ apiKey: 'test', modelId: 'claude-opus-5-6' });

const MILLION = 1_000_000n;
const NOTHING = { inputTokens: 0n, cachedInputTokens: 0n, cacheWriteTokens: 0n, outputTokens: 0n };

// The price list, in micro-dollars, of a million tokens.
it.each([
  { name: 'new input', usage: { inputTokens: MILLION }, micros: 4_000_000n },
  {
    name: 'input read from the cache',
    usage: { inputTokens: MILLION, cachedInputTokens: MILLION },
    micros: 200_000n,
  },
  {
    name: 'input written to the cache',
    usage: { inputTokens: MILLION, cacheWriteTokens: MILLION },
    micros: 5_000_000n,
  },
  { name: 'output', usage: { outputTokens: MILLION }, micros: 20_000_000n },
])('charges $name', ({ usage, micros }) => {
  expect(costMicros({ ...NOTHING, ...usage })).toBe(micros);
});

it('never rounds a cost down', () => {
  expect(costMicros({ ...NOTHING, inputTokens: 1n, cachedInputTokens: 1n })).toBe(1n);
});
