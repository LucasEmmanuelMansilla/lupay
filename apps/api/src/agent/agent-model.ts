import type { LanguageModel, ToolLoopAgentSettings } from 'ai';
import type { AgentUsage } from '../application/ports.ts';

type ProviderOptions = NonNullable<ToolLoopAgentSettings['providerOptions']>;

/** The model behind the agent. Its provider is chosen in composition.ts. */
export type AgentModel = {
  readonly model: LanguageModel;
  readonly options: ProviderOptions;
  /** For the instructions, which never change: it lets the provider keep them cached. */
  readonly instructionsOptions: ProviderOptions;
  readonly costMicros: (
    usage: Omit<AgentUsage, 'costMicros'> & { readonly cacheWriteTokens: bigint },
  ) => bigint;
};
