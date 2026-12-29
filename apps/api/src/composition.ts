import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import { dispatchNextEvent } from './application/dispatch-event.ts';
import type { Dependencies } from './application/ports.ts';
import { createUseCases } from './application/use-cases.ts';
import { createApp, type AppServices } from './http/app.ts';
import { createAuth, type AuthConfig } from './infrastructure/auth.ts';
import type { Database } from './infrastructure/database.ts';
import { createEventHub } from './infrastructure/event-hub.ts';
import { createStore, createUnitOfWork } from './infrastructure/store.ts';

const HEARTBEAT_MS = 20_000;

export function createDependencies(
  db: Database,
  now: Dependencies['now'] = Date.now,
): Dependencies {
  return { now, newId: randomUUID, store: createStore(db), atomically: createUnitOfWork(db) };
}

/** The only place where ports meet their adapters. */
export function compose(options: {
  readonly db: Database;
  readonly auth: AuthConfig;
  readonly logger: Logger;
  readonly clientAddress: AppServices['clientAddress'];
  readonly now?: Dependencies['now'];
  readonly heartbeatMs?: number;
}) {
  const { db, logger } = options;
  const deps = createDependencies(db, options.now);
  const { queries, commands } = createUseCases(deps);
  const hub = createEventHub();
  const app = createApp({
    queries,
    auth: createAuth({ ...deps, db, config: options.auth }),
    subscribe: hub.subscribe,
    clientAddress: options.clientAddress,
    log: {
      request: (entry) => {
        logger.info(entry, 'request');
      },
      failure: (error) => {
        logger.error({ error }, 'unexpected failure');
      },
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
