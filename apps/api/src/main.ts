import { serve } from '@hono/node-server';
import { createApp } from './http/app.ts';
import { parseEnv } from './infrastructure/env.ts';

const env = parseEnv(process.env);

if (env.ok) {
  serve(
    {
      fetch: createApp().fetch,
      hostname: env.value.LUPAY_API_HOST,
      port: env.value.LUPAY_API_PORT,
    },
    ({ address, port }) => {
      console.info(`LuPay API listening on ${address}:${String(port)}`);
    },
  );
} else {
  console.error(`Missing or invalid environment variables: ${env.error.join(', ')}`);
  process.exitCode = 1;
}
