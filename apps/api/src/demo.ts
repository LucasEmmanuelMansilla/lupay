import { connect, migrate } from './infrastructure/database.ts';
import { parseEnv } from './infrastructure/env.ts';
import { createLogger } from './infrastructure/logger.ts';
import { seedDemo } from './seed/seed-demo.ts';
import { readSeedPassword, SEED_PASSWORD_RULE } from './seed/seed-password.ts';
import { startServer } from './server.ts';

// The same server over a database in memory, filled when it starts: every demonstration begins the
// same way, with bills about to expire, and never touches the database of LUPAY_DATABASE_URL.
const IN_MEMORY = 'pglite:';

const logger = createLogger();
const env = parseEnv({ ...process.env, LUPAY_DATABASE_URL: `${IN_MEMORY}memory` });
const password = readSeedPassword(process.env);

if (env.ok && password !== null) {
  const connection = await connect(IN_MEMORY);
  await migrate(connection);
  const { emails } = await seedDemo(connection.db, { now: Date.now(), password });
  logger.info({ accounts: emails.length }, 'demo data created, it is lost when this stops');
  startServer(env.value, connection, logger);
} else {
  logger.fatal(
    { variables: env.ok ? [] : env.error, rule: SEED_PASSWORD_RULE },
    'missing or invalid environment variables',
  );
  process.exitCode = 1;
}
