import { expect, it } from 'vitest';
import { createRevokedKeys } from './revoked-keys.ts';

const HOUR_MS = 60 * 60 * 1000;

it('finds a revoked key however Google wrote it, and remembers the list for a day', async () => {
  let now = 0;
  let requests = 0;
  let isDown = false;
  const isRevoked = createRevokedKeys({
    now: () => now,
    fetch: () => {
      requests += 1;
      const entries = {
        '6681152659205225093': { status: 'REVOKED' },
        c0ffee: { status: 'SUSPENDED' },
      };
      return Promise.resolve(
        isDown ? new Response('', { status: 503 }) : Response.json({ entries }),
      );
    },
  });
  expect(await isRevoked(['5CB837C3E2B1BE85'])).toBe(false);
  expect(await isRevoked(['01', '00C0FFEE'])).toBe(true);
  expect(await isRevoked([6681152659205225093n.toString(16).toUpperCase()])).toBe(true);
  expect(requests).toBe(1);

  isDown = true;
  now = 23 * HOUR_MS;
  expect(await isRevoked(['01'])).toBe(false);
  now = 24 * HOUR_MS;
  await expect(isRevoked(['01'])).rejects.toThrow('503');
});
