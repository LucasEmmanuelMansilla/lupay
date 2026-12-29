import { connect, migrate } from './infrastructure/database.ts';
import { seedDemo } from './seed/seed-demo.ts';

const MIN_PASSWORD_LENGTH = 12;

const { LUPAY_DATABASE_URL: url, LUPAY_SEED_PASSWORD: password } = process.env;

if (url && password && password.length >= MIN_PASSWORD_LENGTH) {
  const connection = await connect(url);
  try {
    await migrate(connection);
    const { emails } = await seedDemo(connection.db, { now: Date.now(), password });
    console.info(`Demo data created. Accounts:\n${emails.join('\n')}`);
  } finally {
    await connection.close();
  }
} else {
  console.error(
    `LUPAY_DATABASE_URL and LUPAY_SEED_PASSWORD (at least ${String(MIN_PASSWORD_LENGTH)} characters) are required`,
  );
  process.exitCode = 1;
}
