import { randomUUID } from 'node:crypto';
import { CalendarDate, Money, TransferNote, type Restriction } from '@lupay/domain';
import { createTestClock } from '@lupay/testing';
import { compose, createDependencies, type AgentConfig } from './composition.ts';
import { connect, migrate, type Connection } from './infrastructure/database.ts';
import { createLogger } from './infrastructure/logger.ts';
import { accounts, bills, restrictions } from './infrastructure/schema.ts';
import { createUser, fund, openAccount } from './seed/open-account.ts';
import { createPhoneFactory } from './test-phone.ts';

export const TEST_PASSWORD = 'not-a-real-password';
export const SERVER_URL = process.env['LUPAY_TEST_DATABASE_URL'];
const BASE_URL = 'http://localhost:3000';
const DAY_MS = 24 * 60 * 60 * 1000;

/** A new database each time: on a PostgreSQL server when there is one, otherwise in memory. */
export async function openTestDatabase(): Promise<Connection> {
  let url = 'pglite:';
  if (SERVER_URL) {
    const name = `test_${randomUUID().replaceAll('-', '')}`;
    const server = await connect(SERVER_URL);
    await server.runScript(`CREATE DATABASE ${name}`);
    await server.close();
    url = Object.assign(new URL(SERVER_URL), { pathname: `/${name}` }).href;
  }
  const connection = await connect(url);
  await migrate(connection);
  return connection;
}

export type Person = {
  readonly userId: string;
  readonly accountId: string;
  readonly name: string;
  readonly email: string;
  readonly alias: string;
  readonly customer: string;
  readonly actor: { readonly userId: string; readonly channel: 'app' };
};

/** The whole server over one database. Each test creates its own people, so they do not mix. */
export async function createTestWallet(
  options: { readonly sessionIdleMinutes?: number; readonly agent?: AgentConfig } = {},
) {
  const connection = await openTestDatabase();
  const { db } = connection;
  const clock = createTestClock(Date.now());
  const deps = createDependencies(db, clock.now);
  const logs: string[] = [];
  const phones = createPhoneFactory();
  let address = '192.0.2.1';
  const server = compose({
    db,
    auth: {
      secret: 'only-for-tests-0123456789-0123456789',
      baseUrl: BASE_URL,
      sessionIdleMinutes: options.sessionIdleMinutes ?? 60,
    },
    agent: options.agent ?? { model: null, budget: { personMicros: 0n, everyoneMicros: 0n } },
    phones: phones.trust,
    logger: createLogger({ write: (line) => logs.push(line) }),
    clientAddress: () => address,
    now: clock.now,
    heartbeatMs: 5,
  });
  let count = 0;

  async function createPerson(
    details: {
      readonly balanceMinor?: bigint;
      readonly role?: 'user' | 'superuser';
    } = {},
  ): Promise<Person> {
    const suffix = String(++count).padStart(4, '0');
    const userId = `user-${suffix}`;
    const accountId = `account-${suffix}`;
    const name = `Persona ${suffix}`;
    const email = `persona${suffix}@lupay.test`;
    const alias = `persona.${suffix}`;
    const customer = suffix.padStart(12, '0');
    const role = details.role ?? 'user';
    const now = clock.now();
    await createUser(db, { id: userId, name, email, role, password: TEST_PASSWORD, now });
    if (role === 'user') {
      await openAccount(db, {
        id: accountId,
        kind: 'user',
        userId,
        holderName: name,
        taxId: `00-0000${suffix}-0`,
        alias,
        customer,
        now,
      });
      if (details.balanceMinor) {
        await fund(deps, accountId, details.balanceMinor);
      }
    }
    return { userId, accountId, name, email, alias, customer, actor: { userId, channel: 'app' } };
  }

  async function createBill(payer: Person, amountMinor: bigint) {
    const id = randomUUID();
    const billerAccountId = `biller-${id}`;
    const at = clock.now();
    await db.insert(accounts).values({
      id: billerAccountId,
      kind: 'biller',
      holderName: 'Luz de Prueba',
      taxId: '',
      entityName: 'LuPay',
      accountType: 'Cuenta de cobro',
      accountNumber: '',
      brand: 'luz-de-prueba',
      createdAt: new Date(at),
    });
    await db.insert(bills).values({
      id,
      billerAccountId,
      accountId: payer.accountId,
      service: 'electricity',
      period: '2026-12',
      amountMinor,
      dueOn: CalendarDate.inArgentina(at).value,
      lateAmountMinor: amountMinor + 100n,
      secondDueOn: CalendarDate.inArgentina(at + 10 * DAY_MS).value,
    });
    return { billId: id, billerAccountId, amount: Money.ofMinor(amountMinor) };
  }

  async function restrict(person: Person, scope: Restriction['details']['scope']) {
    await db.insert(restrictions).values({
      id: randomUUID(),
      userId: person.userId,
      scope,
      reason: 'Nota interna de prueba',
      authorId: person.userId,
      createdAt: new Date(clock.now()),
    });
  }

  const send = (
    from: Person,
    to: { readonly accountId: string },
    amountMinor: bigint,
    details: { readonly key?: string; readonly note?: TransferNote } = {},
  ) =>
    server.commands.transfer(from.actor, {
      toAccountId: to.accountId,
      amount: Money.ofMinor(amountMinor),
      note: details.note ?? TransferNote.empty,
      idempotencyKey: details.key ?? randomUUID(),
    });

  const balanceOf = async ({ accountId }: { readonly accountId: string }) =>
    (await deps.store.ledger.balanceOf(accountId)).minor;

  const requestSignIn = (email: string, password: string, extra: object = {}) =>
    server.app.request('/v1/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: BASE_URL },
      body: JSON.stringify({ email, password, ...extra }),
    });

  /** Returns a client that sends the session cookie. */
  async function signIn(person: Person) {
    const response = await requestSignIn(person.email, TEST_PASSWORD);
    if (!response.ok) {
      throw new Error(`Sign in failed with ${String(response.status)}`);
    }
    const cookie = response.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; ');
    return (path: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      headers.set('cookie', cookie);
      headers.set('origin', BASE_URL);
      return server.app.request(path, { ...init, headers });
    };
  }

  return {
    ...server,
    connection,
    db,
    clock,
    deps,
    logs,
    phones,
    createPerson,
    createBill,
    restrict,
    send,
    balanceOf,
    requestSignIn,
    signIn,
    useAddress: (next: string) => {
      address = next;
    },
  };
}

export type TestWallet = Awaited<ReturnType<typeof createTestWallet>>;
