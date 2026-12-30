import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { compose, createAgentConfig } from './composition.ts';
import { connect, migrate } from './infrastructure/database.ts';
import { parseEnv } from './infrastructure/env.ts';
import { createLogger } from './infrastructure/logger.ts';
import { startPolling } from './infrastructure/polling.ts';

const OUTBOX_IDLE_MS = 500;

const logger = createLogger();
const env = parseEnv(process.env);

if (env.ok) {
  const connection = await connect(env.value.LUPAY_DATABASE_URL);
  await migrate(connection);
  const { app, dispatchNext } = compose({
    db: connection.db,
    auth: {
      secret: env.value.LUPAY_AUTH_SECRET,
      baseUrl: env.value.LUPAY_API_URL,
      sessionIdleMinutes: env.value.LUPAY_SESSION_IDLE_MINUTES,
    },
    agent: createAgentConfig(env.value),
    logger,
    clientAddress: (c) => getConnInfo(c).remote.address ?? 'unknown',
  });
  const stopPolling = startPolling({
    work: dispatchNext,
    idleMs: OUTBOX_IDLE_MS,
    onError: (error) => {
      logger.error({ error }, 'could not read pending events');
    },
  });
  const server = serve(
    { fetch: app.fetch, hostname: env.value.LUPAY_API_HOST, port: env.value.LUPAY_API_PORT },
    ({ address, port }) => {
      logger.info({ address, port }, 'LuPay API listening');
    },
  );
  const stop = () => {
    server.close();
    void stopPolling()
      .then(connection.close)
      .finally(() => process.exit());
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
} else {
  logger.fatal({ variables: env.error }, 'missing or invalid environment variables');
  process.exitCode = 1;
}
