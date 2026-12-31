import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import type { Logger } from 'pino';
import { compose, createAgentConfig } from './composition.ts';
import type { Connection } from './infrastructure/database.ts';
import type { Env } from './infrastructure/env.ts';
import { readGoogleRoots } from './infrastructure/phone-trust.ts';
import { startPolling } from './infrastructure/polling.ts';
import { createRevokedKeys } from './infrastructure/revoked-keys.ts';

const OUTBOX_IDLE_MS = 500;

/** Listens until the process is told to stop, and then closes the database too. */
export function startServer(env: Env, connection: Connection, logger: Logger): void {
  const { app, dispatchNext } = compose({
    db: connection.db,
    auth: {
      secret: env.LUPAY_AUTH_SECRET,
      baseUrl: env.LUPAY_API_URL,
      sessionIdleMinutes: env.LUPAY_SESSION_IDLE_MINUTES,
    },
    agent: createAgentConfig(env),
    phones: {
      appCertificate: env.LUPAY_ANDROID_CERTIFICATE_SHA256,
      roots: readGoogleRoots(),
      isRevoked: createRevokedKeys({ fetch, now: Date.now }),
    },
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
    { fetch: app.fetch, hostname: env.LUPAY_API_HOST, port: env.LUPAY_API_PORT },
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
}
