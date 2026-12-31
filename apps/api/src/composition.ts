import { randomInt, randomUUID } from 'node:crypto';
import { ok } from '@lupay/domain';
import type { Logger } from 'pino';
import type { AgentModel } from './agent/agent-model.ts';
import { createAssistant } from './agent/assistant.ts';
import { createBlockPresenter } from './agent/blocks.ts';
import { newsMessage, outcomeMessage, toChatMessages } from './agent/history.ts';
import { dispatchNextEvent } from './application/dispatch-event.ts';
import type { Dependencies } from './application/ports.ts';
import { createConfirmations, createUseCases } from './application/use-cases.ts';
import { createApp, type AppServices } from './http/app.ts';
import { createAnthropicModel } from './infrastructure/anthropic-model.ts';
import { createAttemptGuard } from './infrastructure/attempt-guard.ts';
import { createAuth, type AuthConfig } from './infrastructure/auth.ts';
import type { Database } from './infrastructure/database.ts';
import type { Env } from './infrastructure/env.ts';
import { createEventHub } from './infrastructure/event-hub.ts';
import { createPhoneTrust, type PhoneTrustConfig } from './infrastructure/phone-trust.ts';
import { createScriptedModel } from './infrastructure/scripted-model.ts';
import { createSecurity, fingerprint } from './infrastructure/security.ts';
import { createStore, createUnitOfWork } from './infrastructure/store.ts';
import { presentNews } from './presentation/admin.ts';
import { createRateLimit } from './rate-limit.ts';

const HEARTBEAT_MS = 20_000;
const RECIPIENT_SEARCHES_PER_MINUTE = 20;

export function createDependencies(
  db: Database,
  now: Dependencies['now'] = Date.now,
): Dependencies {
  return {
    now,
    newId: randomUUID,
    randomDigits: (length) => Array.from({ length }, () => randomInt(10).toString()).join(''),
    fingerprint,
    store: createStore(db),
    atomically: createUnitOfWork(db),
  };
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
  readonly phones: PhoneTrustConfig;
  readonly logger: Logger;
  readonly clientAddress: AppServices['clientAddress'];
  readonly now?: Dependencies['now'];
  readonly heartbeatMs?: number;
}) {
  const { db, logger } = options;
  const deps = createDependencies(db, options.now);
  const useCases = createUseCases(deps);
  const { queries, adminQueries, commands, intents } = useCases;
  const guard = createAttemptGuard(db, deps.now);
  const present = createBlockPresenter(deps);
  const confirmations = createConfirmations(deps, {
    security: createSecurity({ db, guard, secret: options.auth.secret }),
    phones: createPhoneTrust({
      ...options.phones,
      secret: options.auth.secret,
      now: deps.now,
      report: (reason) => {
        logger.warn({ reason }, 'phone not trusted');
      },
    }),
    describeOutcome: (outcome) => outcomeMessage(outcome, present),
  });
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
    listIntents: intents.list,
    confirmations: {
      ...confirmations,
      async confirm(actor, request) {
        const result = await confirmations.confirm(actor, request);
        if (!result.ok) {
          return result;
        }
        const { status, message } = result.value;
        return ok({ status, messages: toChatMessages([message]) });
      },
    },
    auth: createAuth({ ...deps, db, guard, config: options.auth }),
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
    describeNews: (news, options) => newsMessage(news, options, present),
    notify: ({ userId, news }) => {
      hub.notify(userId, presentNews(news));
    },
    reportFailure: ({ id, type }, error) => {
      logger.error({ eventId: id.toString(), type, error }, 'event failed, it will be retried');
    },
  });
  return { app, commands, queries, adminQueries, intents, dispatchNext };
}
