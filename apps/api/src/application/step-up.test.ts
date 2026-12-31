import { ok } from '@lupay/domain';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { devices } from '../infrastructure/schema.ts';
import { createTestWallet, type TestWallet } from '../test-support.ts';
import { registerDevice } from './step-up.ts';

let wallet: TestWallet;
beforeAll(async () => {
  wallet = await createTestWallet();
});
afterAll(() => wallet.connection.close());

it('a PIN replaced while it was being checked no longer registers a phone', async () => {
  const { deps, db } = wallet;
  const { actor } = await wallet.createPerson();
  await deps.store.pins.save(actor.userId, 'old', deps.now());
  const register = registerDevice(deps, {
    security: {
      checkPin: async () => {
        await deps.store.pins.save(actor.userId, 'new', deps.now());
        return ok(undefined);
      },
      secretOf: () => 'secret',
    },
    phones: { isGenuine: () => Promise.resolve(true) },
  });
  expect(await register(actor, { pin: '274951', attestation: null })).toEqual({
    ok: false,
    error: { code: 'PIN_INCORRECT' },
  });
  expect(await db.$count(devices, eq(devices.userId, actor.userId))).toBe(0);
});
