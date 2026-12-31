import { connect, migrate } from './infrastructure/database.ts';
import { parseEnv } from './infrastructure/env.ts';
import { createLogger } from './infrastructure/logger.ts';
import { startServer } from './server.ts';

const logger = createLogger();
const env = parseEnv(process.env);

if (env.ok) {
  const connection = await connect(env.value.LUPAY_DATABASE_URL);
  await migrate(connection);
  startServer(env.value, connection, logger);
} else {
  logger.fatal({ variables: env.error }, 'missing or invalid environment variables');
  process.exitCode = 1;
}
