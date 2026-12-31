import { connect, migrate } from './infrastructure/database.ts';
import { seedDemo } from './seed/seed-demo.ts';
import { readSeedPassword, SEED_PASSWORD_RULE } from './seed/seed-password.ts';

const { LUPAY_DATABASE_URL: url } = process.env;
const password = readSeedPassword(process.env);

if (url && password !== null) {
  const connection = await connect(url);
  try {
    await migrate(connection);
    const { emails } = await seedDemo(connection.db, { now: Date.now(), password });
    console.info(`Demo data created. Accounts:\n${emails.join('\n')}`);
  } finally {
    await connection.close();
  }
} else {
  console.error(`LUPAY_DATABASE_URL is required and ${SEED_PASSWORD_RULE}`);
  process.exitCode = 1;
}
