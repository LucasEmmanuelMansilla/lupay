import { createHmac, randomUUID } from 'node:crypto';
import {
  confirmationText,
  confirmIntentResponseSchema,
  deviceChallengeResponseSchema,
  conversationResponseSchema,
  errorResponseSchema,
  intentsResponseSchema,
  meResponseSchema,
  registerDeviceResponseSchema,
  type ConfirmationProof,
} from '@lupay/contracts';
import { Money, TransferNote } from '@lupay/domain';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PreparedIntent, PrepareRequest } from '../application/prepare-intent.ts';
import {
  accounts,
  auditLog,
  bills,
  devices,
  intents,
  ledgerEntries,
  messages,
  pins,
} from '../infrastructure/schema.ts';
import type { PhoneDetails } from '../test-phone.ts';
import { createTestWallet, TEST_PASSWORD, type Person, type TestWallet } from '../test-support.ts';

const PIN = '274951';
const WRONG_PIN = '274952';
const MINUTE_MS = 60_000;

let wallet: TestWallet;
let visitors = 0;
beforeAll(async () => {
  wallet = await createTestWallet();
});
afterAll(() => wallet.connection.close());

type Client = Awaited<ReturnType<TestWallet['signIn']>>;

const send = (client: Client, method: string, path: string, body?: object) =>
  client(path, { method, ...(body && { body: JSON.stringify(body) }) });

async function codeOf(response: Response): Promise<string> {
  return response.ok ? 'OK' : errorResponseSchema.parse(await response.json()).error.code;
}

/** A person with a session, a conversation and a PIN: what the app has before confirming. */
async function open(balanceMinor = 100_000n) {
  const person = await wallet.createPerson({ balanceMinor });
  wallet.useAddress(`10.1.0.${String(++visitors)}`);
  const client = await wallet.signIn(person);
  const started = await client('/v1/conversations', { method: 'POST' });
  const { conversationId } = conversationResponseSchema.parse(await started.json());
  const pinSet = await send(client, 'PUT', '/v1/pin', { password: TEST_PASSWORD, pin: PIN });
  expect(pinSet.status).toBe(204);

  const tryPrepare = (request: PrepareRequest, replaces: string | null = null) =>
    wallet.intents.prepare(person.actor, { conversationId, replaces, request });
  const prepare = async (request: PrepareRequest, replaces: string | null = null) => {
    const prepared = await tryPrepare(request, replaces);
    if (!prepared.ok) {
      throw new Error(`It was not prepared: ${prepared.error.code}`);
    }
    return prepared.value;
  };
  const attest = async (details: PhoneDetails = {}) => {
    const response = await send(client, 'POST', '/v1/devices/challenge');
    const { challenge } = deviceChallengeResponseSchema.parse(await response.json());
    return wallet.phones.attest(challenge, details);
  };
  const tryRegister = (attestation: object | null, pin = PIN) =>
    send(client, 'POST', '/v1/devices', { pin, attestation });
  return {
    person,
    client,
    conversationId,
    attest,
    tryRegister,
    tryPrepare,
    prepare,
    prepareTransfer: (to: Person, amountMinor = 1_000n, replaces: string | null = null) =>
      prepare(
        {
          kind: 'transfer',
          to: to.alias,
          amount: Money.ofMinor(amountMinor),
          note: TransferNote.empty,
        },
        replaces,
      ),
    confirm: (
      { intentId, contentHash, nonce }: PreparedIntent,
      proof: ConfirmationProof = { method: 'pin', pin: PIN },
      changes: object = {},
    ) =>
      send(client, 'POST', `/v1/intents/${intentId}/confirm`, {
        contentHash,
        nonce,
        proof,
        ...changes,
      }),
    cancel: ({ intentId }: PreparedIntent) =>
      send(client, 'POST', `/v1/intents/${intentId}/cancel`),
    registerDevice: async (pin = PIN) => {
      const response = await tryRegister(await attest(), pin);
      return registerDeviceResponseSchema.parse(await response.json());
    },
    statusOf: async ({ intentId }: PreparedIntent) => {
      const response = await client(`/v1/conversations/${conversationId}/intents`);
      const body = intentsResponseSchema.parse(await response.json());
      return body.intents.find((intent) => intent.intentId === intentId)?.status;
    },
    history: async () =>
      conversationResponseSchema.parse(await (await client('/v1/conversations/latest')).json())
        .messages,
  };
}

type Wallet = Awaited<ReturnType<typeof open>>;

const sign = (
  device: { readonly deviceId: string; readonly secret: string },
  intent: PreparedIntent,
): ConfirmationProof => ({
  method: 'device',
  deviceId: device.deviceId,
  signature: createHmac('sha256', Buffer.from(device.secret, 'hex'))
    .update(confirmationText(intent))
    .digest('hex'),
});

const entriesOf = (person: Person) =>
  wallet.db.select().from(ledgerEntries).where(eq(ledgerEntries.accountId, person.accountId));

/** Neither the money, nor the alias, nor the intent changed. */
async function expectNothingDone(from: Wallet, intent: PreparedIntent, balance = 100_000n) {
  expect(await wallet.balanceOf(from.person)).toBe(balance);
  expect(await from.statusOf(intent)).toBe('awaiting_confirmation');
}

describe('preparing', () => {
  it('moves nothing and leaves the operation waiting', async () => {
    const [ana, beto] = [await open(), await open()];
    const intent = await ana.prepareTransfer(beto.person);
    await expectNothingDone(ana, intent);
    expect(await entriesOf(ana.person)).toHaveLength(1); // The initial balance.
    expect(intent.view).toMatchObject({ kind: 'transfer', recipient: { isNew: true } });
  });

  it('checks the rules before showing a card', async () => {
    const [ana, beto] = [await open(5_000n), await open()];
    const amount = Money.ofMinor(5_001n);
    const note = TransferNote.empty;
    const to = beto.person.alias;
    expect(await ana.tryPrepare({ kind: 'transfer', to, amount, note })).toMatchObject({
      error: { code: 'INSUFFICIENT_FUNDS' },
    });
    expect(
      await ana.tryPrepare({ kind: 'transfer', to: ana.person.alias, amount, note }),
    ).toMatchObject({ ok: false });
    expect(await ana.tryPrepare({ kind: 'bill_payment', billId: 'nothing' })).toMatchObject({
      error: { code: 'BILL_NOT_FOUND' },
    });
    expect(await ana.tryPrepare({ kind: 'alias_change', alias: beto.person.alias })).toMatchObject({
      error: { code: 'ALIAS_TAKEN' },
    });
  });

  it('nobody prepares in the conversation nor with the bill of someone else', async () => {
    const [ana, beto] = [await open(), await open()];
    const request: PrepareRequest = { kind: 'alias_change', alias: 'ana.intrusa' };
    expect(
      await wallet.intents.prepare(ana.person.actor, {
        conversationId: beto.conversationId,
        replaces: null,
        request,
      }),
    ).toMatchObject({ error: { code: 'CONVERSATION_NOT_FOUND' } });
    const { billId } = await wallet.createBill(beto.person, 500n);
    expect(await ana.tryPrepare({ kind: 'bill_payment', billId })).toMatchObject({
      error: { code: 'BILL_NOT_FOUND' },
    });
  });

  it('a change leaves the previous one without effect', async () => {
    const [ana, beto, carla] = [await open(), await open(), await open()];
    const first = await ana.prepareTransfer(beto.person, 1_000n);
    const second = await ana.prepareTransfer(beto.person, 2_000n);
    expect(await ana.statusOf(first)).toBe('superseded');
    // To another person it is another operation, unless it says that it corrects the first.
    const other = await ana.prepareTransfer(carla.person, 3_000n);
    expect(await ana.statusOf(second)).toBe('awaiting_confirmation');
    const corrected = await ana.prepareTransfer(beto.person, 3_000n, other.intentId);
    expect(await ana.statusOf(other)).toBe('superseded');
    expect(await codeOf(await ana.confirm(first))).toBe('INTENT_SUPERSEDED');
    expect(await codeOf(await ana.confirm(corrected))).toBe('OK');
    expect(await wallet.balanceOf(ana.person)).toBe(97_000n);
  });

  it('cannot cancel what another person is about to confirm', async () => {
    const [ana, beto] = [await open(), await open()];
    const intent = await beto.prepareTransfer(ana.person);
    await ana.prepareTransfer(beto.person, 1_000n, intent.intentId);
    expect(await beto.statusOf(intent)).toBe('awaiting_confirmation');
  });
});

describe('confirming', () => {
  it('sends the money with the PIN and leaves the receipt in the conversation', async () => {
    const [ana, beto] = [await open(), await open()];
    const intent = await ana.prepareTransfer(beto.person, 2_500n);
    const response = await ana.confirm(intent);
    const body = confirmIntentResponseSchema.parse(await response.json());
    expect(body.status).toBe('settled');
    expect(body.messages).toMatchObject([
      {
        role: 'assistant',
        parts: [
          {
            type: 'data-block',
            data: {
              type: 'receipt',
              data: {
                operation: {
                  amount: { amountMinor: '2500' },
                  balanceAfter: { amountMinor: '97500' },
                  recipient: { holderName: beto.person.name },
                },
              },
            },
          },
        ],
      },
    ]);
    expect(await wallet.balanceOf(ana.person)).toBe(97_500n);
    expect(await wallet.balanceOf(beto.person)).toBe(102_500n);
    expect(await ana.statusOf(intent)).toBe('settled');
    expect(await ana.history()).toEqual(body.messages);
    const trail = await wallet.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.actorUserId, ana.person.userId))
      .orderBy(asc(auditLog.id));
    expect(trail).toMatchObject([
      { action: 'pin_change', channel: 'app', newValue: {} },
      { action: 'transfer', channel: 'agent' },
    ]);
  });

  it('pays a bill once, and changes the alias telling everyone', async () => {
    const ana = await open();
    const { billId } = await wallet.createBill(ana.person, 4_000n);
    const payment = await ana.prepare({ kind: 'bill_payment', billId });
    expect(await codeOf(await ana.confirm(payment))).toBe('OK');
    expect(await wallet.balanceOf(ana.person)).toBe(96_000n);
    expect(await ana.tryPrepare({ kind: 'bill_payment', billId })).toMatchObject({
      error: { code: 'BILL_ALREADY_PAID' },
    });
    const change = await ana.prepare({ kind: 'alias_change', alias: 'ana.confirma' });
    expect(await codeOf(await ana.confirm(change))).toBe('OK');
    expect(await wallet.queries.getAccountData(ana.person.actor)).toMatchObject({
      value: { alias: 'ana.confirma' },
    });
  });

  it('accepts the signature of the phone, but only for what it signed', async () => {
    const [ana, beto] = [await open(), await open()];
    const device = await ana.registerDevice();
    const first = await ana.prepareTransfer(beto.person, 1_000n);
    const { billId } = await wallet.createBill(ana.person, 500n);
    const second = await ana.prepare({ kind: 'bill_payment', billId });
    expect(await codeOf(await ana.confirm(first, sign(device, second)))).toBe(
      'DEVICE_NOT_RECOGNIZED',
    );
    await expectNothingDone(ana, first);
    expect(await codeOf(await ana.confirm(first, sign(device, first)))).toBe('OK');
    expect(await codeOf(await ana.confirm(second, sign(device, first)))).toBe(
      'DEVICE_NOT_RECOGNIZED',
    );
    expect(await wallet.balanceOf(ana.person)).toBe(99_000n);
  });

  it('the phone of another person, a replaced one or one without its secret do not serve', async () => {
    const [ana, beto] = [await open(), await open()];
    const old = await ana.registerDevice();
    const current = await ana.registerDevice();
    const foreign = await beto.registerDevice();
    const intent = await ana.prepareTransfer(beto.person);
    for (const device of [
      old,
      foreign,
      { ...current, secret: old.secret },
      { deviceId: randomUUID(), secret: current.secret },
    ]) {
      expect(await codeOf(await ana.confirm(intent, sign(device, intent)))).toBe(
        'DEVICE_NOT_RECOGNIZED',
      );
    }
    // A new PIN also forgets the phones.
    await send(ana.client, 'PUT', '/v1/pin', { password: TEST_PASSWORD, pin: '905172' });
    expect(await codeOf(await ana.confirm(intent, sign(current, intent)))).toBe(
      'DEVICE_NOT_RECOGNIZED',
    );
    await expectNothingDone(ana, intent);
  });

  it('is impossible without a proof, whatever the body says', async () => {
    const [ana, beto] = [await open(), await open()];
    const intent = await ana.prepareTransfer(beto.person);
    const pin: ConfirmationProof = { method: 'pin', pin: PIN };
    for (const changes of [
      { proof: undefined },
      { proof: null },
      { proof: { method: 'none' } },
      { proof: { method: 'pin' } },
      { proof: { method: 'pin', pin: '' } },
      { proof: { method: 'device', deviceId: randomUUID(), signature: '' } },
      { approved: true },
      { userId: beto.person.userId },
      { amount: '1' },
    ]) {
      expect((await ana.confirm(intent, pin, changes)).status).toBe(400);
    }
    expect(await codeOf(await ana.confirm(intent, { method: 'pin', pin: WRONG_PIN }))).toBe(
      'PIN_INCORRECT',
    );
    for (const changes of [{ nonce: randomUUID() }, { contentHash: '0'.repeat(64) }]) {
      expect(await codeOf(await ana.confirm(intent, pin, changes))).toBe('INTENT_CONTENT_MISMATCH');
    }
    await expectNothingDone(ana, intent);
  });

  it('an intent of someone else looks like one that does not exist', async () => {
    const [ana, beto] = [await open(), await open()];
    const intent = await ana.prepareTransfer(beto.person);
    const missing = { ...intent, intentId: randomUUID() };
    for (const act of [beto.confirm, beto.cancel]) {
      const [foreign, unknown] = [await act(intent), await act(missing)];
      expect(foreign.status).toBe(404);
      expect(await foreign.text()).toBe(await unknown.text());
    }
    const path = `/v1/conversations/${ana.conversationId}/intents`;
    expect((await beto.client(path)).status).toBe(404);
    await expectNothingDone(ana, intent);
  });

  it('asks for a PIN when there is none', async () => {
    const [ana, beto] = [await open(), await open()];
    await wallet.db.delete(pins).where(eq(pins.userId, ana.person.userId));
    const intent = await ana.prepareTransfer(beto.person);
    expect(await codeOf(await ana.confirm(intent))).toBe('PIN_NOT_SET');
    await expectNothingDone(ana, intent);
  });

  it('expires after five minutes', async () => {
    const [ana, beto] = [await open(), await open()];
    const intent = await ana.prepareTransfer(beto.person);
    wallet.clock.advance(5 * MINUTE_MS);
    expect(await ana.statusOf(intent)).toBe('expired');
    expect(await codeOf(await ana.confirm(intent))).toBe('INTENT_EXPIRED');
    expect(await codeOf(await ana.cancel(intent))).toBe('INTENT_EXPIRED');
    expect(await wallet.balanceOf(ana.person)).toBe(100_000n);
  });

  it('can be cancelled, and then it is over', async () => {
    const [ana, beto] = [await open(), await open()];
    const intent = await ana.prepareTransfer(beto.person);
    expect((await ana.cancel(intent)).status).toBe(204);
    expect(await ana.statusOf(intent)).toBe('cancelled');
    expect(await codeOf(await ana.confirm(intent))).toBe('INTENT_NOT_PENDING');
    expect(await wallet.balanceOf(ana.person)).toBe(100_000n);
    expect(await ana.history()).toEqual([]);
  });
});

describe('repeating (INV-5)', () => {
  it('returns the same receipt and moves the money once', async () => {
    const [ana, beto] = [await open(), await open()];
    const intent = await ana.prepareTransfer(beto.person);
    const confirm = async () =>
      confirmIntentResponseSchema.parse(await (await ana.confirm(intent)).json());
    const first = await confirm();
    wallet.clock.advance(10 * MINUTE_MS); // Even later, when it would have expired.
    expect(await confirm()).toEqual(first);
    expect(await wallet.balanceOf(ana.person)).toBe(99_000n);
  });

  it('ten confirmations at the same time move the money once', async () => {
    const [ana, beto] = [await open(), await open()];
    const device = await ana.registerDevice();
    const intent = await ana.prepareTransfer(beto.person);
    const proof = sign(device, intent);
    const responses = await Promise.all(
      Array.from({ length: 10 }, async () => ana.confirm(intent, proof)),
    );
    const receipts = await Promise.all(
      responses.map(async (response) => {
        const { status, messages: told } = confirmIntentResponseSchema.parse(await response.json());
        return `${status} ${told.map(({ id }) => id).join()}`;
      }),
    );
    expect(new Set(receipts).size).toBe(1);
    expect(await wallet.balanceOf(ana.person)).toBe(99_000n);
    expect(await ana.history()).toHaveLength(1);
  });

  it('confirming and cancelling at the same time has a single ending', async () => {
    const [ana, beto] = [await open(), await open()];
    const device = await ana.registerDevice();
    const intent = await ana.prepareTransfer(beto.person);
    await Promise.all([ana.confirm(intent, sign(device, intent)), ana.cancel(intent)]);
    const status = await ana.statusOf(intent);
    expect(['settled', 'cancelled']).toContain(status);
    expect(await wallet.balanceOf(ana.person)).toBe(status === 'settled' ? 99_000n : 100_000n);
  });
});

describe('everything is checked again', () => {
  it('a balance that is no longer enough', async () => {
    const [ana, beto, carla] = [await open(10_000n), await open(), await open()];
    const intent = await ana.prepareTransfer(beto.person, 8_000n);
    await wallet.send(ana.person, carla.person, 5_000n);
    const body = confirmIntentResponseSchema.parse(await (await ana.confirm(intent)).json());
    expect(body).toMatchObject({
      status: 'failed',
      messages: [
        {
          parts: [
            {
              data: {
                type: 'error_notice',
                data: { code: 'INSUFFICIENT_FUNDS', amount: { amountMinor: '3000' } },
              },
            },
          ],
        },
      ],
    });
    expect(await ana.statusOf(intent)).toBe('failed');
    expect(await wallet.balanceOf(ana.person)).toBe(5_000n);
  });

  it.each(['transfers', 'all'] as const)('a block of %s that came later', async (scope) => {
    const [ana, beto] = [await open(), await open()];
    const intent = await ana.prepareTransfer(beto.person);
    await wallet.restrict(ana.person, scope);
    const response = await ana.confirm(intent);
    // A total block also closes the session, so the request does not even arrive.
    const text = await response.text();
    expect(text).not.toContain('Nota interna');
    expect(await wallet.balanceOf(ana.person)).toBe(100_000n);
    if (scope === 'transfers') {
      expect(text).toContain('restriction_notice');
    }
  });

  it('a recipient that changed the alias, even before the event arrives', async () => {
    const [ana, beto] = [await open(), await open()];
    const intent = await ana.prepareTransfer(beto.person);
    const change = await beto.prepare({ kind: 'alias_change', alias: 'beto.renovado' });
    await beto.confirm(change);
    expect(await codeOf(await ana.confirm(intent))).toBe('INTENT_SUPERSEDED');
    expect(await ana.statusOf(intent)).toBe('superseded');
    expect(await wallet.balanceOf(ana.person)).toBe(100_000n);
  });

  it('an alias that someone else took first', async () => {
    const [ana, beto] = [await open(), await open()];
    const request: PrepareRequest = { kind: 'alias_change', alias: 'nombre.disputado' };
    const [first, second] = [await ana.prepare(request), await beto.prepare(request)];
    expect(await codeOf(await ana.confirm(first))).toBe('OK');
    expect(await (await beto.confirm(second)).text()).toContain('ALIAS_TAKEN');
    expect(await beto.statusOf(second)).toBe('failed');
  });

  it('a bill whose amount changed because the day ended', async () => {
    const ana = await open();
    const { billId } = await wallet.createBill(ana.person, 4_000n);
    const intent = await ana.prepare({ kind: 'bill_payment', billId });
    await wallet.db.update(bills).set({ dueOn: '2020-01-01' }).where(eq(bills.id, billId));
    expect(await codeOf(await ana.confirm(intent))).toBe('INTENT_SUPERSEDED');
    expect(await wallet.balanceOf(ana.person)).toBe(100_000n);
  });

  it('a recipient whose name or identifier is no longer the one shown', async () => {
    const [ana, beto] = [await open(), await open()];
    const intent = await ana.prepareTransfer(beto.person);
    await wallet.db
      .update(accounts)
      .set({ holderName: 'Otra Persona' })
      .where(eq(accounts.id, beto.person.accountId));
    expect(await codeOf(await ana.confirm(intent))).toBe('INTENT_SUPERSEDED');
    expect(await wallet.balanceOf(ana.person)).toBe(100_000n);
  });

  it('content altered in the database', async () => {
    const [ana, beto] = [await open(), await open()];
    const intent = await ana.prepareTransfer(beto.person);
    const [row] = await wallet.db.select().from(intents).where(eq(intents.id, intent.intentId));
    await wallet.db
      .update(intents)
      .set({ content: Object.assign({}, row?.content, { amountMinor: '90000' }) })
      .where(eq(intents.id, intent.intentId));
    expect(await codeOf(await ana.confirm(intent))).toBe('INTENT_SUPERSEDED');
    expect(await wallet.balanceOf(ana.person)).toBe(100_000n);
  });
});

describe('PIN and phones', () => {
  it('blocks whoever guesses the PIN, also with many attempts at the same time', async () => {
    const [ana, beto] = [await open(), await open()];
    const intent = await ana.prepareTransfer(beto.person);
    const wrong: ConfirmationProof = { method: 'pin', pin: WRONG_PIN };
    const codes = await Promise.all(
      Array.from({ length: 8 }, async () => codeOf(await ana.confirm(intent, wrong))),
    );
    expect(codes.filter((code) => code === 'PIN_INCORRECT')).toHaveLength(5);
    expect(codes.filter((code) => code === 'TOO_MANY_ATTEMPTS')).toHaveLength(3);
    const blocked = await ana.confirm(intent); // The right one does not serve either.
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await ana.tryRegister(null)).status).toBe(429);
    await expectNothingDone(ana, intent);
    wallet.clock.advance(MINUTE_MS);
    expect(await codeOf(await ana.confirm(intent))).toBe('OK');
  });

  it('a new PIN needs the password, and simple ones are rejected', async () => {
    const ana = await open();
    const change = async (password: string, pin: string) =>
      codeOf(await send(ana.client, 'PUT', '/v1/pin', { password, pin }));
    expect(await change('not-the-password', '905172')).toBe('PASSWORD_INCORRECT');
    expect(await change(TEST_PASSWORD, '123456')).toBe('PIN_INVALID');
    expect(await change(TEST_PASSWORD, '777777')).toBe('PIN_INVALID');
    expect(await change(TEST_PASSWORD, '12345')).toBe('INVALID_REQUEST');
    expect(await change(TEST_PASSWORD, '905172')).toBe('OK');
  });

  it('a phone is registered only with the PIN', async () => {
    const ana = await open();
    expect(await codeOf(await ana.tryRegister(await ana.attest(), WRONG_PIN))).toBe(
      'PIN_INCORRECT',
    );
    await ana.registerDevice();
    const rows = await wallet.db
      .select()
      .from(devices)
      .where(eq(devices.userId, ana.person.userId));
    expect(rows).toHaveLength(1);
  });

  it.each<[string, string, PhoneDetails]>([
    ['whose bootloader is unlocked', 'system', { isLocked: false }],
    ['with a system that is not the original', 'system', { bootState: 1 }],
    ['that is an emulator', 'software', { securityLevel: 0 }],
    ['with a copy of the app signed by someone else', 'app', { appSigner: 'ef'.repeat(32) }],
    ['with another app', 'app', { packageName: 'com.lupay.app.falsa' }],
    ['that answers to another challenge', 'challenge', { challenge: 'old' }],
    ['that nobody known vouches for', 'chain', { isUnknownMaker: true }],
    ['whose maker lost the key', 'revoked', { isRevoked: true }],
    ['with a certificate signed by the key of an app', 'chain', { isExtended: true }],
  ])('a phone %s cannot sign, and the PIN goes on working', async (_, reason, details) => {
    const [ana, beto] = [await open(), await open()];
    expect(await codeOf(await ana.tryRegister(await ana.attest(details)))).toBe(
      'DEVICE_NOT_TRUSTED',
    );
    const warnings = wallet.logs.filter((line) => line.includes('phone not trusted'));
    expect(warnings.at(-1)).toContain(`"reason":"${reason}"`);
    expect(await wallet.db.$count(devices, eq(devices.userId, ana.person.userId))).toBe(0);
    expect(await codeOf(await ana.confirm(await ana.prepareTransfer(beto.person)))).toBe('OK');
  });

  it('an attestation is needed, and serves only its owner and for five minutes', async () => {
    const [ana, beto] = [await open(), await open()];
    const attestation = await ana.attest();
    expect(await codeOf(await ana.tryRegister(null))).toBe('DEVICE_NOT_TRUSTED');
    expect(await codeOf(await beto.tryRegister(attestation))).toBe('DEVICE_NOT_TRUSTED');
    const garbage = { ...attestation, certificates: ['AAAA', 'MIIB'] };
    expect(await codeOf(await ana.tryRegister(garbage))).toBe('DEVICE_NOT_TRUSTED');
    expect(await codeOf(await ana.tryRegister(attestation))).toBe('OK');
    wallet.clock.advance(5 * MINUTE_MS);
    expect(await codeOf(await ana.tryRegister(attestation))).toBe('DEVICE_NOT_TRUSTED');
  });

  it('the app knows whether there is a PIN', async () => {
    const person = await wallet.createPerson();
    wallet.useAddress(`10.1.0.${String(++visitors)}`);
    const client = await wallet.signIn(person);
    const hasPin = async () => meResponseSchema.parse(await (await client('/v1/me')).json()).hasPin;
    expect(await hasPin()).toBe(false);
    await send(client, 'PUT', '/v1/pin', { password: TEST_PASSWORD, pin: PIN });
    expect(await hasPin()).toBe(true);
  });

  it('no secret is saved as it is, nor reaches the logs', async () => {
    const [ana, beto] = [await open(), await open()];
    const { secret } = await ana.registerDevice();
    const intent = await ana.prepareTransfer(beto.person);
    await ana.confirm(intent);
    const saved = JSON.stringify([
      await wallet.db.select().from(pins),
      await wallet.db.select().from(devices),
      await wallet.db.select({ value: auditLog.newValue }).from(auditLog),
      await wallet.db.select({ content: messages.content }).from(messages),
    ]);
    for (const text of [PIN, secret, intent.nonce]) {
      expect(saved).not.toContain(text);
      expect(wallet.logs.join('\n')).not.toContain(text);
    }
  });
});
