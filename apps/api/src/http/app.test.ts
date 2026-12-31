import {
  accountResponseSchema,
  balanceResponseSchema,
  billsResponseSchema,
  contactsResponseSchema,
  healthResponseSchema,
  limitsResponseSchema,
  meResponseSchema,
  movementSchema,
  movementsResponseSchema,
  recipientResponseSchema,
} from '@lupay/contracts';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sessions } from '../infrastructure/schema.ts';
import { createTestWallet, TEST_PASSWORD, type Person, type TestWallet } from '../test-support.ts';

const MINUTE_MS = 60 * 1000;

let wallet: TestWallet;
let addresses = 0;
beforeAll(async () => {
  wallet = await createTestWallet();
});
beforeEach(() => {
  // The limit per address must not mix one test with another.
  wallet.useAddress(`192.0.2.${String(++addresses)}`);
});
afterAll(() => wallet.connection.close());

type Client = Awaited<ReturnType<TestWallet['signIn']>>;

const resolve = (client: Client, aliasOrIdentifier: string) =>
  client('/v1/recipients/resolve', {
    method: 'POST',
    body: JSON.stringify({ aliasOrIdentifier }),
  });

async function sessionOf(person: Person) {
  const [session] = await wallet.db
    .select()
    .from(sessions)
    .where(eq(sessions.userId, person.userId));
  return session;
}

it('reports health using the shared contract and security headers', async () => {
  const response = await wallet.app.request('/health');
  expect(response.status).toBe(200);
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(healthResponseSchema.parse(await response.json())).toEqual({ status: 'ok' });
});

describe('access', () => {
  /** Every route of the server. A new one makes this test fail until it is reviewed here. */
  const PUBLIC = ['GET /health', 'POST /v1/auth/sign-in/email', 'POST /v1/auth/sign-out'];
  const PRIVATE = [
    'GET /v1/account',
    'GET /v1/balance',
    'GET /v1/bills',
    'GET /v1/contacts',
    'GET /v1/conversations/:id/intents',
    'GET /v1/conversations/latest',
    'GET /v1/events',
    'GET /v1/limits',
    'GET /v1/me',
    'GET /v1/movements',
    'GET /v1/movements/:id',
    'POST /v1/chat',
    'POST /v1/conversations',
    'POST /v1/devices',
    'POST /v1/devices/challenge',
    'POST /v1/intents/:id/cancel',
    'POST /v1/intents/:id/confirm',
    'POST /v1/recipients/resolve',
    'POST /v1/shortcuts',
    'PUT /v1/pin',
  ];

  it('has no other routes, and only a confirmation moves money or changes data', () => {
    const routes = wallet.app.routes.filter(({ method }) => method !== 'ALL');
    const names = new Set(routes.map(({ method, path }) => `${method} ${path}`));
    expect([...names].sort()).toEqual([...PUBLIC, ...PRIVATE].sort());
  });

  it.each(PRIVATE)('%s requires a session', async (route) => {
    const [method = '', path = ''] = route.split(' ');
    const response = await wallet.app.request(path, { method });
    expect(response.status).toBe(401);
    const forged = { cookie: 'better-auth.session_token=forged.signature' };
    expect((await wallet.app.request(path, { method, headers: forged })).status).toBe(401);
  });

  it.each(['/sign-up/email', '/update-user', '/change-email', '/list-sessions', '/ok'])(
    'does not expose %s from better-auth',
    async (path) => {
      for (const method of ['GET', 'POST']) {
        const response = await wallet.app.request(`/v1/auth${path}`, { method });
        expect([401, 404]).toContain(response.status);
      }
    },
  );

  it('nobody reads data of another person through any route', async () => {
    const ana = await wallet.createPerson({ balanceMinor: 777_777n });
    const beto = await wallet.createPerson({ balanceMinor: 5_000n });
    const carla = await wallet.createPerson();
    const secret = await wallet.send(ana, carla, 123_321n);
    await wallet.createBill(ana, 456_654n);
    await wallet.send(beto, carla, 10n);
    const transactionId = secret.ok ? secret.value.transactionId : '';
    const client = await wallet.signIn(beto);

    const hints = [
      `?userId=${ana.userId}&accountId=${ana.accountId}`,
      `?actor=${ana.userId}&role=superuser`,
    ];
    const ofAna = [ana.name, ana.alias, ana.userId, ana.accountId, ana.customer];
    const amounts = ['654456', '777777', '123321', '456654'];
    for (const route of PRIVATE.filter((name) => name.startsWith('GET'))) {
      const path = route.replace('GET ', '').replace(':id', transactionId);
      if (path === '/v1/events') {
        continue; // Covered below: it only listens to the user of the session.
      }
      for (const query of ['', ...hints]) {
        const response = await client(path + query, {
          headers: { 'x-user-id': ana.userId, 'x-role': 'superuser' },
        });
        const body = await response.text();
        for (const text of [...ofAna, ...amounts]) {
          expect(body, `${path}${query}`).not.toContain(text);
        }
      }
    }
    // A movement of someone else looks exactly like one that does not exist.
    const foreign = await client(`/v1/movements/${transactionId}`);
    const missing = await client('/v1/movements/nothing');
    expect(foreign.status).toBe(404);
    expect(await foreign.text()).toBe(await missing.text());
  });

  it('events reach only their owner', async () => {
    const ana = await wallet.createPerson();
    const beto = await wallet.createPerson();
    const response = await (await wallet.signIn(beto))('/v1/events');
    await wallet.commands.changeAlias(ana.actor, { alias: 'ana.privada' });
    await wallet.commands.changeAlias(beto.actor, { alias: 'beto.privado' });
    while (await wallet.dispatchNext());
    await wallet.db.delete(sessions).where(eq(sessions.userId, beto.userId));
    // Closing the session also closes the stream, so the whole text can be read.
    const received = await response.text();
    expect(received).toContain('beto.privado');
    expect(received).not.toContain('ana.privada');
  });

  it('a person has a limit of requests and of open connections', async () => {
    const [ana, beto] = [await wallet.createPerson(), await wallet.createPerson()];
    const client = await wallet.signIn(ana);
    const other = await wallet.signIn(beto);
    const oldest = await client('/v1/events');
    await Promise.all(Array.from({ length: 5 }, async () => client('/v1/events')));
    expect(await oldest.text()).toContain('event: ready'); // It ended, so it can be read whole.
    const statuses = await Promise.all(
      Array.from({ length: 240 }, async () => (await client('/v1/me')).status),
    );
    expect(statuses.filter((status) => status === 429)).toHaveLength(6);
    expect((await other('/v1/me')).status).toBe(200);
    await wallet.db.delete(sessions).where(eq(sessions.userId, ana.userId));
  });

  it('the superuser has no wallet of their own', async () => {
    const admin = await wallet.createPerson({ role: 'superuser' });
    const client = await wallet.signIn(admin);
    expect(meResponseSchema.parse(await (await client('/v1/me')).json())).toEqual({
      userId: admin.userId,
      role: 'superuser',
      hasPin: false,
    });
    expect((await client('/v1/balance')).status).toBe(404);
  });
});

describe('queries', () => {
  it('answer with the shared contracts', async () => {
    const ana = await wallet.createPerson({ balanceMinor: 10_000n });
    const beto = await wallet.createPerson();
    for (const amount of [1n, 2n, 3n]) {
      await wallet.send(ana, beto, amount);
    }
    await wallet.createBill(ana, 500n);
    const client = await wallet.signIn(ana);
    const get = async (path: string) => {
      const response = await client(path);
      expect(response.headers.get('cache-control')).toBe('no-store');
      return response.json();
    };

    expect(balanceResponseSchema.parse(await get('/v1/balance'))).toEqual({
      balance: { amountMinor: '9994', currency: 'ARS' },
    });
    const account = accountResponseSchema.parse(await get('/v1/account'));
    expect(account).toMatchObject({ alias: ana.alias, identifier: { kind: 'cvu' } });
    expect(account.maskedTaxId).toMatch(/^•••• .{3}$/);
    expect(limitsResponseSchema.parse(await get('/v1/limits')).remainingToday.amountMinor).toBe(
      '299999994',
    );
    expect(billsResponseSchema.parse(await get('/v1/bills')).bills).toHaveLength(1);
    expect(contactsResponseSchema.parse(await get('/v1/contacts')).contacts).toHaveLength(1);

    const amounts: string[] = [];
    let next: string | null = '';
    while (next !== null) {
      const before: string = next ? `&before=${next}` : '';
      const page = movementsResponseSchema.parse(await get(`/v1/movements?limit=2${before}`));
      amounts.push(...page.movements.map(({ amount }) => amount.amountMinor));
      next = page.next;
      const [first] = page.movements;
      const detail = movementSchema.parse(await get(`/v1/movements/${first?.id ?? ''}`));
      expect(detail).toEqual(first);
    }
    expect(amounts).toEqual(['-3', '-2', '-1', '10000']);
  });

  it.each(['?limit=0', '?limit=51', '?limit=x', '?before=-1', '?before=1e3'])(
    'reject %s',
    async (query) => {
      const client = await wallet.signIn(await wallet.createPerson());
      expect((await client(`/v1/movements${query}`)).status).toBe(400);
    },
  );

  it('find a recipient by alias or CVU, with a limit against scanning', async () => {
    const ana = await wallet.createPerson();
    const beto = await wallet.createPerson();
    const client = await wallet.signIn(ana);
    const found = recipientResponseSchema.parse(await (await resolve(client, beto.alias)).json());
    expect(found).toMatchObject({ accountId: beto.accountId, isOwn: false, hasRecentAlias: false });
    const byCvu = await resolve(client, found.identifier?.value ?? '');
    expect(recipientResponseSchema.parse(await byCvu.json())).toEqual(found);
    expect((await resolve(client, 'no.existe')).status).toBe(404);
    expect((await resolve(client, 'x')).status).toBe(400);
    expect((await client('/v1/recipients/resolve', { method: 'POST', body: '{' })).status).toBe(
      400,
    );

    for (let i = 0; i < 15; i++) {
      await resolve(client, 'no.existe');
    }
    expect((await resolve(client, beto.alias)).status).toBe(429);
    wallet.clock.advance(MINUTE_MS);
    expect((await resolve(client, beto.alias)).status).toBe(200);
  });

  it('reject bodies that are too large', async () => {
    const response = await wallet.requestSignIn('a@lupay.test', 'x'.repeat(20_000));
    expect(response.status).toBe(413);
  });

  it('hide unexpected failures from the outside', async () => {
    const client = await wallet.signIn(await wallet.createPerson());
    // PostgreSQL does not accept a null character inside a text.
    const broken = await client('/v1/movements/%00');
    expect(broken.status).toBe(500);
    expect(await broken.json()).toEqual({ error: { code: 'INTERNAL_ERROR' } });
  });
});

describe('sign in', () => {
  it('answers the same for a wrong password and an unknown email', async () => {
    const ana = await wallet.createPerson();
    const wrong = await wallet.requestSignIn(ana.email, 'wrong');
    const unknown = await wallet.requestSignIn('nobody@lupay.test', 'wrong');
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(await wrong.text()).toBe(await unknown.text());
  });

  it.each(['known', 'unknown'])('blocks a %s email progressively', async (kind) => {
    const email = kind === 'known' ? (await wallet.createPerson()).email : 'ghost@lupay.test';
    const attempt = async () => {
      wallet.useAddress(`198.51.100.${String(++addresses)}`); // As if it came from many places.
      return (await wallet.requestSignIn(email, 'wrong')).status;
    };
    // At the same time: counting only after checking the password would let them all through.
    const statuses = await Promise.all(Array.from({ length: 8 }, attempt));
    expect(statuses.filter((status) => status === 401)).toHaveLength(5);
    expect(statuses.filter((status) => status === 429)).toHaveLength(3);
    wallet.clock.advance(MINUTE_MS);
    expect(await attempt()).toBe(401);
    wallet.clock.advance(MINUTE_MS);
    expect(await attempt()).toBe(429); // The second block lasts two minutes.
    if (kind === 'known') {
      expect((await wallet.requestSignIn(email, TEST_PASSWORD)).status).toBe(429);
      wallet.clock.advance(MINUTE_MS);
      expect((await wallet.requestSignIn(email, TEST_PASSWORD)).status).toBe(200);
      expect(await attempt()).toBe(401); // Signing in starts the count again.
      expect(await attempt()).toBe(401);
    }
  });

  it('a request rejected for its origin does not clear the failed attempts', async () => {
    const { email } = await wallet.createPerson();
    for (let i = 0; i < 4; i++) {
      await wallet.requestSignIn(email, 'wrong');
    }
    const foreign = await wallet.app.request('/v1/auth/sign-in/email', {
      method: 'POST',
      headers: { origin: 'https://evil.test', cookie: 'any=1' },
      body: JSON.stringify({ email, password: 'wrong' }),
    });
    expect(foreign.status).toBe(403);
    expect((await wallet.requestSignIn(email, 'wrong')).status).toBe(429);
  });

  it('limits attempts from one address, even with different emails', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      statuses.push((await wallet.requestSignIn(`many${String(i)}@lupay.test`, 'x')).status);
    }
    expect(statuses.at(9)).toBe(401);
    expect(statuses.at(10)).toBe(429);
  });

  it('ignores options that only better-auth understands', async () => {
    const ana = await wallet.createPerson();
    const extra = { callbackURL: 'https://evil.test', rememberMe: false };
    expect((await wallet.requestSignIn(ana.email, TEST_PASSWORD, extra)).status).toBe(400);
  });

  it('closes the session when signing out', async () => {
    const ana = await wallet.createPerson();
    const client = await wallet.signIn(ana);
    expect((await client('/v1/me')).status).toBe(200);
    expect((await client('/v1/auth/sign-out', { method: 'POST' })).status).toBe(200);
    expect((await client('/v1/me')).status).toBe(401);
    expect(await sessionOf(ana)).toBeUndefined();
  });

  it('a blocked person cannot enter, nor go on with an open session', async () => {
    const ana = await wallet.createPerson();
    const client = await wallet.signIn(ana);
    await wallet.restrict(ana, 'login');
    const response = await client('/v1/balance');
    expect(response.status).toBe(403);
    expect(await response.text()).not.toContain('Nota interna');
    expect((await wallet.requestSignIn(ana.email, TEST_PASSWORD)).status).toBe(403);
  });
});

describe('session length', () => {
  const minutesLeft = async (person: Person) =>
    Math.round((((await sessionOf(person))?.expiresAt.getTime() ?? 0) - Date.now()) / MINUTE_MS);
  /** better-auth reads the system clock, so time passes by moving the session instead. */
  const age = async (person: Person, minutes: number) => {
    const session = await sessionOf(person);
    await wallet.db
      .update(sessions)
      .set({ expiresAt: new Date((session?.expiresAt.getTime() ?? 0) - minutes * MINUTE_MS) })
      .where(eq(sessions.userId, person.userId));
  };

  beforeEach(() => {
    wallet.clock.set(Date.now());
  });

  it.each([
    ['user', 60],
    ['superuser', 10],
  ] as const)('of a %s is %i minutes without use', async (role, minutes) => {
    const person = await wallet.createPerson({ role });
    const client = await wallet.signIn(person);
    expect(await minutesLeft(person)).toBe(minutes);
    await age(person, minutes - 1);
    expect((await client('/v1/me')).status).toBe(200);
    expect(await minutesLeft(person)).toBe(minutes); // Using it renews it.
    await age(person, minutes);
    expect((await client('/v1/me')).status).toBe(401);
  });
});

it('logs carry no personal data', async () => {
  const ana = await wallet.createPerson({ balanceMinor: 100n });
  const client = await wallet.signIn(ana);
  await client('/v1/account');
  await resolve(client, ana.alias);
  await client('/v1/movements/some-id%00');
  const text = wallet.logs.join('');
  expect(text).toContain('/v1/movements/:id');
  expect(text).toContain('/v1/auth/sign-in/email');
  expect(text).toContain('unexpected failure');
  for (const secret of [ana.email, ana.alias, ana.name, ana.userId, TEST_PASSWORD, 'some-id']) {
    expect(text).not.toContain(secret);
  }
});
