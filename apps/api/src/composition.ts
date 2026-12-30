import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import type { AgentModel } from './agent/agent-model.ts';
import { createAssistant } from './agent/assistant.ts';
import { dispatchNextEvent } from './application/dispatch-event.ts';
import type { Dependencies } from './application/ports.ts';
import { createUseCases } from './application/use-cases.ts';
import { createApp, type AppServices } from './http/app.ts';
import { createAnthropicModel } from './infrastructure/anthropic-model.ts';
import { createAuth, type AuthConfig } from './infrastructure/auth.ts';
import type { Database } from './infrastructure/database.ts';
import type { Env } from './infrastructure/env.ts';
import { createEventHub } from './infrastructure/event-hub.ts';
import { createScriptedModel } from './infrastructure/scripted-model.ts';
import { createStore, createUnitOfWork } from './infrastructure/store.ts';
import { createRateLimit } from './rate-limit.ts';

const HEARTBEAT_MS = 20_000;
const RECIPIENT_SEARCHES_PER_MINUTE = 20;

export function createDependencies(
  db: Database,
  now: Dependencies['now'] = Date.now,
): Dependencies {
  return { now, newId: randomUUID, store: createStore(db), atomically: createUnitOfWork(db) };
}

export type AgentConfig = {
  /** Null leaves only the shortcuts. */
  readonly model: AgentModel | null;
  readonly budget: { readonly personMicros: bigint; readonly everyoneMicros: bigint };
};

export function createAgentConfig(env: Env): AgentConfig {
  const { LUPAY_AGENT_MODEL: modelId, LUPAY_ANTHROPIC_API_KEY: apiKey = '' } = env;
  const chooseModel = () => {
    switch (modelId) {
      case 'off':
        return null;
      case 'scripted':
        return createScriptedModel();
      default:
        return createAnthropicModel({ apiKey, modelId });
    }
  };
  return {
    model: chooseModel(),
    budget: {
      personMicros: env.LUPAY_AGENT_PERSON_DAILY_USD,
      everyoneMicros: env.LUPAY_AGENT_TOTAL_DAILY_USD,
    },
  };
}

/** The only place where ports meet their adapters. */
export function compose(options: {
  readonly db: Database;
  readonly auth: AuthConfig;
  readonly agent: AgentConfig;
  readonly logger: Logger;
  readonly clientAddress: AppServices['clientAddress'];
  readonly now?: Dependencies['now'];
  readonly heartbeatMs?: number;
}) {
  const { db, logger } = options;
  const deps = createDependencies(db, options.now);
  const useCases = createUseCases(deps);
  const { queries, commands } = useCases;
  const hub = createEventHub();
  const allowSearch = createRateLimit({
    max: RECIPIENT_SEARCHES_PER_MINUTE,
    windowMs: 60_000,
    now: deps.now,
  });
  const logFailure = (error: unknown) => {
    logger.error({ error }, 'unexpected failure');
  };
  const app = createApp({
    queries,
    auth: createAuth({ ...deps, db, config: options.auth }),
    assistant: createAssistant({
      useCases,
      agentModel: options.agent.model,
      budget: options.agent.budget,
      allowSearch,
      newId: deps.newId,
      now: deps.now,
      log: {
        turn: (entry) => {
          logger.info(entry, 'agent turn');
        },
        failure: logFailure,
      },
    }),
    allowSearch,
    subscribe: hub.subscribe,
    clientAddress: options.clientAddress,
    log: {
      request: (entry) => {
        logger.info(entry, 'request');
      },
      failure: logFailure,
    },
    now: deps.now,
    heartbeatMs: options.heartbeatMs ?? HEARTBEAT_MS,
  });
  const dispatchNext = dispatchNextEvent(deps, {
    notify: hub.notify,
    reportFailure: ({ id, type }, error) => {
      logger.error({ eventId: id.toString(), type, error }, 'event failed, it will be retried');
    },
  });
  return { app, commands, queries, dispatchNext };
}
