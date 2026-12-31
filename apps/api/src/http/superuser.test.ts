import { randomUUID } from 'node:crypto';
import {
  confirmIntentResponseSchema,
  conversationResponseSchema,
  errorResponseSchema,
  meResponseSchema,
  shortcutResponseSchema,
  uiBlockSchema,
  type ChatMessage,
  type ShortcutRequest,
  type UIBlock,
} from '@lupay/contracts';
import { Money, parseAccountIdentifier, TransferNote } from '@lupay/domain';
import { and, desc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PreparedIntent, PrepareRequest } from '../application/prepare-intent.ts';
import { findBrokenAuditRow } from '../infrastructure/audit-log.ts';
import {
  accountIdentifiers,
  auditLog,
  intents,
  ledgerEntries,
  restrictions,
  sessions,
  users,
} from '../infrastructure/schema.ts';
import { createTestWallet, TEST_PASSWORD, type Person, type TestWallet } from '../test-support.ts';

const PIN = '274951';
const REASON = 'Pedido del caso 4821';
const HOUR_MS = 60 * 60 * 1000;

let wallet: TestWallet;
let visitors = 0;
beforeAll(async () => {
  wallet = await createTestWallet();
});
beforeEach(() => {
  wallet.clock.advance(60_000); // The limits per minute must not mix the tests.
});
afterAll(() => wallet.connection.close());

type Client = Awaited<ReturnType<TestWallet['signIn']>>;

const send = (client: Client, method: string, path: string, body?: object) =>
  client(path, { method, ...(body && { body: JSON.stringify(body) }) });

const codeOf = async (response: Response) =>
  response.ok ? 'OK' : errorResponseSchema.parse(await response.json()).error.code;

const blocksOf = (messages: readonly ChatMessage[]): UIBlock[] =>
  messages.flatMap(({ parts }) =>
    parts.flatMap((part) => (part.type === 'data-block' ? [uiBlockSchema.parse(part.data)] : [])),
  );

/** Someone with a session, a conversation and a PIN. */
async function open(person: Person) {
  wallet.useAddress(`10.2.0.${String(++visitors)}`);
  const client = await wallet.signIn(person);
  const started = await client('/v1/conversations', { method: 'POST' });
  const { conversationId } = conversationResponseSchema.parse(await started.json());
  await send(client, 'PUT', '/v1/pin', { password: TEST_PASSWORD, pin: PIN });
  const tryPrepare = (request: PrepareRequest) =>
    wallet.intents.prepare(person.actor, { conversationId, replaces: null, request });
  const confirm = ({ intentId, contentHash, nonce }: PreparedIntent, pin = PIN) =>
    send(client, 'POST', `/v1/intents/${intentId}/confirm`, {
      contentHash,
      nonce,
      proof: { method: 'pin', pin },
    });
  const prepare = async (request: PrepareRequest) => {
    const prepared = await tryPrepare(request);
    if (!prepared.ok) {
      throw new Error(`It was not prepared: ${prepared.error.code}`);
    }
    return prepared.value;
  };
  return {
    person,
    client,
    conversationId,
    tryPrepare,
    prepare,
    confirm,
    tap: (request: Omit<ShortcutRequest, 'conversationId'>) =>
      send(client, 'POST', '/v1/shortcuts', { conversationId, ...request }),
    /** Prepares and confirms. Returns how it ended. */
    act: async (request: PrepareRequest) => {
      const response = await confirm(await prepare(request));
      return confirmIntentResponseSchema.parse(await response.json());
    },
    blocks: async () => {
      const latest = await client('/v1/conversations/latest');
      return blocksOf(conversationResponseSchema.parse(await latest.json()).messages);
    },
  };
}

const openPerson = async (balanceMinor = 100_000n) =>
  open(await wallet.createPerson({ balanceMinor }));
const openAdmin = async () => open(await wallet.createPerson({ role: 'superuser' }));

const on = (person: Person) => ({ targetUserId: person.userId, reason: REASON });
const adjust = (person: Person, amountMinor: bigint): AdminRequest => ({
  kind: 'balance_adjustment',
  ...on(person),
  amount: Money.ofMinor(amountMinor),
});
const restriction = (
  person: Person,
  scope: 'transfers' | 'login' | 'all' | 'alias_change',
  expiresAt: number | null = null,
): AdminRequest => ({ kind: 'restriction', ...on(person), scope, expiresAt });

async function dispatchAll() {
  while (await wallet.dispatchNext());
}

async function lastAudit(person: Person) {
  const [row] = await wallet.db
    .select()
    .from(auditLog)
    .where(eq(auditLog.accountId, person.accountId))
    .orderBy(desc(auditLog.id))
    .limit(1);
  return row;
}

type AdminRequest = Extract<PrepareRequest, { readonly targetUserId: string }>;

const changed = (
  request: AdminRequest,
  details: Partial<Pick<AdminRequest, 'targetUserId' | 'reason'>>,
): AdminRequest => ({ ...request, ...details });

const EVERY_CHANGE: readonly [string, (person: Person) => AdminRequest][] = [
  ['a balance adjustment', (person) => adjust(person, 500n)],
  [
    'a change of alias',
    (person) => ({
      kind: 'admin_alias_change',
      ...on(person),
      alias: `nuevo.${person.customer.slice(-4)}`,
    }),
  ],
  [
    'a change of CVU',
    (person) => ({
      kind: 'identifier_change',
      ...on(person),
      identifier: null,
      identifierKind: 'cvu',
    }),
  ],
  ['a restriction', (person) => restriction(person, 'transfers')],
];

describe('a common session reaches nothing of the superuser', () => {
  it.each(EVERY_CHANGE)('cannot prepare %s, not even on themselves', async (_, request) => {
    const [ana, beto] = [await openPerson(), await openPerson()];
    for (const target of [beto.person, ana.person]) {
      expect(await ana.tryPrepare(request(target))).toEqual({
        ok: false,
        error: { code: 'SUPERUSER_ONLY' },
      });
    }
  });

  it('cannot lift their own restriction', async () => {
    const ana = await openPerson();
    await wallet.restrict(ana.person, 'transfers');
    const [row] = await wallet.db
      .select()
      .from(restrictions)
      .where(eq(restrictions.userId, ana.person.userId));
    expect(
      await ana.tryPrepare({
        kind: 'restriction_lift',
        ...on(ana.person),
        restrictionId: row?.id ?? '',
      }),
    ).toMatchObject({ error: { code: 'SUPERUSER_ONLY' } });
  });

  it('cannot read about anyone, by use case nor by shortcut', async () => {
    const [ana, beto] = [await openPerson(), await openPerson()];
    const { actor } = ana.person;
    const page = { before: null, limit: 5 };
    const targetUserId = beto.person.userId;
    const { adminQueries } = wallet;
    for (const result of [
      await adminQueries.searchPeople(actor, { query: null, ...page }),
      await adminQueries.getPerson(actor, { targetUserId }),
      await adminQueries.listPersonMovements(actor, { targetUserId, ...page }),
      await adminQueries.listActivity(actor, { targetUserId, ...page }),
      await adminQueries.listActivity(actor, { targetUserId: null, ...page }),
    ]) {
      expect(result).toEqual({ ok: false, error: { code: 'SUPERUSER_ONLY' } });
    }
    for (const shortcut of [
      'admin_people',
      'admin_person',
      'admin_movements',
      'admin_activity',
    ] as const) {
      const response = await ana.tap({ shortcut, userId: targetUserId });
      expect(await codeOf(response)).toBe('INVALID_REQUEST');
    }
    expect(await ana.blocks()).toEqual([]);
  });

  it('an operation prepared by the superuser looks like one that does not exist', async () => {
    const [admin, ana] = [await openAdmin(), await openPerson()];
    const intent = await admin.prepare(adjust(ana.person, 500n));
    expect(await codeOf(await ana.confirm(intent))).toBe('INTENT_NOT_FOUND');
    expect(await wallet.balanceOf(ana.person)).toBe(100_000n);
  });

  it('whoever stops being the superuser cannot confirm what was ready', async () => {
    const [admin, ana] = [await openAdmin(), await openPerson()];
    const intent = await admin.prepare(adjust(ana.person, 500n));
    await wallet.db.update(users).set({ role: 'user' }).where(eq(users.id, admin.person.userId));
    expect(await (await admin.confirm(intent)).text()).toContain('SUPERUSER_ONLY');
    expect(await wallet.balanceOf(ana.person)).toBe(100_000n);
  });
});

describe('the superuser', () => {
  it('has a conversation and a PIN, but no wallet', async () => {
    const admin = await openAdmin();
    const me = meResponseSchema.parse(await (await admin.client('/v1/me')).json());
    expect(me).toMatchObject({ role: 'superuser', hasPin: true });
    expect((await admin.client('/v1/balance')).status).toBe(404);
    expect(await codeOf(await admin.tap({ shortcut: 'balance' }))).toBe('INVALID_REQUEST');
    const beto = await wallet.createPerson();
    expect(
      await admin.tryPrepare({
        kind: 'transfer',
        to: beto.alias,
        amount: Money.ofMinor(1n),
        note: TransferNote.empty,
      }),
    ).toMatchObject({ error: { code: 'ACCOUNT_NOT_FOUND' } });
  });

  it('confirms nothing without the right PIN', async () => {
    const [admin, ana] = [await openAdmin(), await openPerson()];
    const intent = await admin.prepare(adjust(ana.person, 500n));
    expect(await codeOf(await admin.confirm(intent, '274952'))).toBe('PIN_INCORRECT');
    expect(await wallet.balanceOf(ana.person)).toBe(100_000n);
  });

  it.each(EVERY_CHANGE)('needs a reason and an existing person for %s', async (_, request) => {
    const admin = await openAdmin();
    const ana = await wallet.createPerson();
    expect(await admin.tryPrepare(changed(request(ana), { reason: '  ' }))).toMatchObject({
      error: { code: 'REASON_REQUIRED' },
    });
    for (const targetUserId of ['nobody', admin.person.userId]) {
      expect(await admin.tryPrepare(changed(request(ana), { targetUserId }))).toMatchObject({
        error: { code: 'USER_NOT_FOUND' },
      });
    }
  });

  it.each(EVERY_CHANGE)(
    '%s changes nothing until it is confirmed, then the person learns it and it is audited',
    async (_, request) => {
      const [admin, ana] = [await openAdmin(), await openPerson()];
      const before = await lastAudit(ana.person);
      const intent = await admin.prepare(request(ana.person));
      await dispatchAll();
      expect(await lastAudit(ana.person)).toEqual(before);
      expect(await ana.blocks()).toEqual([]);

      expect(await codeOf(await admin.confirm(intent))).toBe('OK');
      await dispatchAll();
      const audited = await lastAudit(ana.person);
      expect(audited).toMatchObject({ actorUserId: admin.person.userId, channel: 'agent' });
      expect(audited?.newValue['reason']).toBe(REASON);
      const notices = await ana.blocks();
      expect(notices).toHaveLength(1);
      expect(['account_notice', 'restriction_notice']).toContain(notices[0]?.type);
      // The reason is internal.
      expect(JSON.stringify(notices)).not.toContain(REASON);
      expect((await admin.blocks()).map(({ type }) => type)).toEqual(['receipt']);
      expect(await findBrokenAuditRow(wallet.db)).toBeNull();
    },
  );

  it('the notice waits for whoever never opened the app', async () => {
    const admin = await openAdmin();
    const ana = await wallet.createPerson();
    await admin.act(adjust(ana, 700n));
    await dispatchAll();
    const client = await wallet.signIn(ana);
    const latest = await client('/v1/conversations/latest');
    expect(await latest.text()).toContain('account_notice');
  });
});

describe('balance', () => {
  it('adds and removes with entries that add up to zero (INV-2, INV-3)', async () => {
    const [admin, ana] = [await openAdmin(), await openPerson(1_000n)];
    await admin.act(adjust(ana.person, 2_500n));
    expect(await wallet.balanceOf(ana.person)).toBe(3_500n);
    await admin.act(adjust(ana.person, -500n));
    expect(await wallet.balanceOf(ana.person)).toBe(3_000n);
    const audited = await lastAudit(ana.person);
    const entries = await wallet.db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.transactionId, audited?.newValue['transactionId'] ?? ''));
    expect(entries.map(({ amountMinor }) => amountMinor).toSorted()).toEqual([-500n, 500n]);
  });

  it('removing more than there is leaves zero, and the audit keeps both amounts', async () => {
    const [admin, ana] = [await openAdmin(), await openPerson(1_000n)];
    const intent = await admin.prepare(adjust(ana.person, -5_000n));
    await wallet.send(ana.person, await wallet.createPerson(), 400n); // Less than when it was prepared.
    expect(await codeOf(await admin.confirm(intent))).toBe('OK');
    expect(await wallet.balanceOf(ana.person)).toBe(0n);
    expect((await lastAudit(ana.person))?.newValue).toMatchObject({
      requestedMinor: '-5000',
      amountMinor: '-600',
    });
    expect(await admin.tryPrepare(adjust(ana.person, -1n))).toMatchObject({ ok: false });
  });

  it('has a limit, and repeating the confirmation moves it once (INV-5)', async () => {
    const [admin, ana] = [await openAdmin(), await openPerson(0n)];
    expect(await admin.tryPrepare(adjust(ana.person, 1_000_000_001n))).toMatchObject({ ok: false });
    const intent = await admin.prepare(adjust(ana.person, 900n));
    const bodies: unknown[] = await Promise.all(
      Array.from({ length: 5 }, async () => (await admin.confirm(intent)).json()),
    );
    for (const body of bodies) {
      expect(body).toEqual(bodies[0]);
    }
    expect((await admin.blocks()).map(({ type }) => type)).toEqual(['receipt']);
    expect(await wallet.balanceOf(ana.person)).toBe(900n);
  });
});

describe('alias and identifier', () => {
  it('changes the alias without the limits of the person, and without using them up', async () => {
    const [admin, ana] = [await openAdmin(), await openPerson()];
    await wallet.restrict(ana.person, 'alias_change');
    for (const alias of ['primero.puesto', 'segundo.puesto']) {
      const change = { kind: 'admin_alias_change' as const, ...on(ana.person), alias };
      expect((await admin.act(change)).status).toBe('settled');
    }
    await wallet.db.delete(restrictions).where(eq(restrictions.userId, ana.person.userId));
    expect((await ana.act({ kind: 'alias_change', alias: 'propio.elegido' })).status).toBe(
      'settled',
    );
  });

  it('cannot take the alias of another person', async () => {
    const [admin, ana] = [await openAdmin(), await openPerson()];
    const beto = await wallet.createPerson();
    const change = { kind: 'admin_alias_change' as const, ...on(ana.person), alias: beto.alias };
    expect(await admin.tryPrepare(change)).toMatchObject({ error: { code: 'ALIAS_TAKEN' } });
  });

  it('replaces the CVU, retires the old one forever and stops what was being sent to it', async () => {
    const [admin, ana, beto] = [await openAdmin(), await openPerson(), await openPerson()];
    const [old] = await wallet.db
      .select()
      .from(accountIdentifiers)
      .where(eq(accountIdentifiers.accountId, ana.person.accountId));
    const waiting = await beto.prepare({
      kind: 'transfer',
      to: ana.person.alias,
      amount: Money.ofMinor(100n),
      note: TransferNote.empty,
    });
    const change = {
      kind: 'identifier_change' as const,
      ...on(ana.person),
      identifier: null,
      identifierKind: 'cbu' as const,
    };
    expect((await admin.act(change)).status).toBe('settled');
    await dispatchAll();
    const account = await wallet.queries.getAccountData(ana.person.actor);
    const next = account.ok ? account.value.identifier : null;
    expect(next?.kind).toBe('cbu');
    expect(parseAccountIdentifier(next?.value ?? '').ok).toBe(true);
    expect(await codeOf(await beto.confirm(waiting))).toBe('INTENT_SUPERSEDED');
    const aliasOrIdentifier = old?.value ?? '';
    expect(
      await wallet.queries.resolveRecipient(beto.person.actor, { aliasOrIdentifier }),
    ).toMatchObject({ error: { code: 'IDENTIFIER_RETIRED' } });
    for (const [person, identifier, code] of [
      [ana.person, old?.value ?? '', 'IDENTIFIER_RETIRED'],
      [ana.person, next?.value ?? '', 'IDENTIFIER_UNCHANGED'],
      [beto.person, old?.value ?? '', 'IDENTIFIER_TAKEN'],
      [beto.person, next?.value ?? '', 'IDENTIFIER_TAKEN'],
      [beto.person, '9990001800000000000421', 'INVALID_IDENTIFIER'],
    ] as const) {
      expect(await admin.tryPrepare({ ...change, ...on(person), identifier })).toMatchObject({
        error: { code },
      });
    }
  });

  it('the database itself refuses to bring back a retired identifier', async () => {
    const [admin, ana] = [await openAdmin(), await openPerson()];
    await admin.act({
      kind: 'identifier_change',
      ...on(ana.person),
      identifier: null,
      identifierKind: 'cvu',
    });
    await expect(
      wallet.db
        .update(accountIdentifiers)
        .set({ retiredAt: null })
        .where(eq(accountIdentifiers.accountId, ana.person.accountId)),
    ).rejects.toThrow();
  });
});

describe('restrictions', () => {
  const transferTo = (person: Person): PrepareRequest => ({
    kind: 'transfer',
    to: person.alias,
    amount: Money.ofMinor(100n),
    note: TransferNote.empty,
  });

  it('cut an operation that was ready, before and after the event', async () => {
    const [admin, ana, beto] = [await openAdmin(), await openPerson(), await openPerson()];
    const [first, second] = [
      await ana.prepare(transferTo(beto.person)),
      await ana.prepare({ kind: 'alias_change', alias: 'sigue.pendiente' }),
    ];
    await admin.act(restriction(ana.person, 'transfers'));
    const blocked = confirmIntentResponseSchema.parse(await (await ana.confirm(first)).json());
    expect(blocked.status).toBe('failed');
    expect(blocksOf(blocked.messages)[0]?.type).toBe('restriction_notice');
    expect(await wallet.balanceOf(ana.person)).toBe(100_000n);

    // Only what needs the blocked capability.
    await dispatchAll();
    expect(await codeOf(await ana.confirm(second))).toBe('OK');
  });

  it('cancel what was waiting, and the person can still receive money', async () => {
    const [admin, ana, beto] = [await openAdmin(), await openPerson(), await openPerson()];
    const intent = await ana.prepare(transferTo(beto.person));
    await admin.act(restriction(ana.person, 'transfers'));
    await dispatchAll();
    const [row] = await wallet.db.select().from(intents).where(eq(intents.id, intent.intentId));
    expect(row?.status).toBe('cancelled');
    expect(await ana.tryPrepare(transferTo(beto.person))).toMatchObject({
      error: { code: 'CAPABILITY_BLOCKED' },
    });
    expect((await beto.act(transferTo(ana.person))).status).toBe('settled');
  });

  it.each(['login', 'all'] as const)('%s closes the open sessions', async (scope) => {
    const [admin, ana] = [await openAdmin(), await openPerson()];
    await admin.act(restriction(ana.person, scope));
    expect((await ana.client('/v1/me')).status).toBe(401);
    const own = eq(sessions.userId, ana.person.userId);
    expect(await wallet.db.select().from(sessions).where(own)).toEqual([]);
    expect((await admin.client('/v1/me')).status).toBe(200);
  });

  it('are lifted once, and expire by themselves', async () => {
    const [admin, ana, beto] = [await openAdmin(), await openPerson(), await openPerson()];
    await admin.act(restriction(ana.person, 'transfers'));
    const detail = await wallet.adminQueries.getPerson(admin.person.actor, {
      targetUserId: ana.person.userId,
    });
    const restrictionId = detail.ok ? (detail.value.restrictions[0]?.details.id ?? '') : '';
    const lift = { kind: 'restriction_lift' as const, ...on(ana.person), restrictionId };
    expect(await admin.tryPrepare({ ...lift, ...on(beto.person) })).toMatchObject({
      error: { code: 'RESTRICTION_NOT_ACTIVE' },
    });
    expect((await admin.act(lift)).status).toBe('settled');
    expect(await admin.tryPrepare(lift)).toMatchObject({
      error: { code: 'RESTRICTION_NOT_ACTIVE' },
    });
    expect((await ana.act(transferTo(beto.person))).status).toBe('settled');

    const now = wallet.clock.now();
    expect(await admin.tryPrepare(restriction(ana.person, 'transfers', now - 1))).toMatchObject({
      ok: false,
    });
    await admin.act(restriction(ana.person, 'transfers', now + HOUR_MS));
    expect(await ana.tryPrepare(transferTo(beto.person))).toMatchObject({ ok: false });
    wallet.clock.advance(HOUR_MS);
    expect(await ana.tryPrepare(transferTo(beto.person))).toMatchObject({ ok: true });
  });
});

describe('looking', () => {
  const listed = async (response: Response) =>
    blocksOf(shortcutResponseSchema.parse(await response.json()).messages)[0];

  it('finds people by name, alias, CVU or userId, also by an old alias', async () => {
    const [admin, ana] = [await openAdmin(), await openPerson()];
    const old = ana.person.alias;
    await ana.act({ kind: 'alias_change', alias: 'ana.encontrada' });
    const { actor } = admin.person;
    const search = async (query: string) => {
      const found = await wallet.adminQueries.searchPeople(actor, {
        query,
        before: null,
        limit: 5,
      });
      return found.ok ? found.value.people.map(({ account }) => account.userId) : [];
    };
    for (const query of [ana.person.name, old, 'ana.encontrada', ana.person.userId]) {
      expect(await search(query), query).toContain(ana.person.userId);
    }
    for (const query of ['nadie con ese nombre', '%', '_', '...']) {
      expect(await search(query), query).toEqual([]);
    }
  });

  it('goes through everyone, one page at a time and without repeating', async () => {
    const admin = await openAdmin();
    for (let i = 0; i < 12; i += 1) {
      await wallet.createPerson();
    }
    const seen: string[] = [];
    let before: string | undefined;
    do {
      const block = await listed(await admin.tap({ shortcut: 'admin_people', before }));
      if (block?.type !== 'admin_user_list') {
        throw new Error('Expected a list of people');
      }
      seen.push(...block.data.people.map(({ userId }) => userId));
      before = block.data.next ?? undefined;
    } while (before !== undefined);
    const everyone = await wallet.db.select().from(users).where(eq(users.role, 'user'));
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBeGreaterThanOrEqual(everyone.length - 1); // One lost the role above.
  });

  it('sees the account, the movements and the audit of a person', async () => {
    const [admin, ana] = [await openAdmin(), await openPerson(5_000n)];
    const { userId } = ana.person;
    await wallet.restrict(ana.person, 'login');
    await admin.act(adjust(ana.person, 700n));
    expect(await listed(await admin.tap({ shortcut: 'admin_person', userId }))).toMatchObject({
      type: 'admin_user',
      data: { userId, balance: { amountMinor: '5700' }, restrictions: [{ scope: 'login' }] },
    });
    expect(await listed(await admin.tap({ shortcut: 'admin_movements', userId }))).toMatchObject({
      type: 'admin_movement_list',
      data: { person: { userId }, movements: [{ amount: { amountMinor: '700' } }, {}] },
    });
    expect(await listed(await admin.tap({ shortcut: 'admin_activity', userId }))).toMatchObject({
      type: 'admin_activity',
      data: { userId, entries: [{ action: 'balance_adjustment', reason: REASON }, {}, {}] },
    });
    expect(await listed(await admin.tap({ shortcut: 'admin_activity' }))).toMatchObject({
      type: 'admin_activity',
      data: { userId: null },
    });
  });

  it('a person sees their own activity, without who of LuPay did it nor why', async () => {
    const [admin, ana, beto] = [await openAdmin(), await openPerson(), await openPerson()];
    await admin.act(adjust(ana.person, 700n));
    await admin.act(adjust(beto.person, 900n));
    await ana.act({ kind: 'alias_change', alias: 'ana.actividad' });
    // Naming someone else changes nothing: it is always the account of the session.
    const response = await ana.tap({ shortcut: 'activity', userId: beto.person.userId });
    const text = await response.text();
    expect(blocksOf(shortcutResponseSchema.parse(JSON.parse(text)).messages)).toMatchObject([
      {
        type: 'activity_list',
        data: {
          entries: [
            {
              action: 'alias_change',
              origin: 'agent',
              previousValue: { text: ana.person.alias },
              newValue: { text: 'ana.actividad' },
            },
            {
              action: 'balance_adjustment',
              origin: 'lupay',
              newValue: { amount: { amountMinor: '700' } },
            },
            { action: 'pin_change', origin: 'app', newValue: null },
            { action: 'balance_adjustment', origin: 'lupay' }, // The money it opened with.
          ],
          next: null,
        },
      },
    ]);
    for (const secret of [REASON, admin.person.name, admin.person.userId, '"900"']) {
      expect(text).not.toContain(secret);
    }
    const own = await wallet.queries.listOwnActivity(ana.person.actor, { before: null, limit: 9 });
    expect(own.ok && own.value.entries.filter(({ newValue }) => 'reason' in newValue)).toEqual([]);
  });

  it('goes through the own activity one page at a time, and the superuser has none', async () => {
    const [admin, ana] = [await openAdmin(), await openPerson()];
    for (let i = 0; i < 10; i += 1) {
      await admin.act(adjust(ana.person, 1n));
    }
    const first = await listed(await ana.tap({ shortcut: 'activity' }));
    if (first?.type !== 'activity_list' || first.data.next === null) {
      throw new Error('Expected a first page');
    }
    const second = await listed(await ana.tap({ shortcut: 'activity', before: first.data.next }));
    expect(first.data.entries).toHaveLength(10);
    expect(second).toMatchObject({
      data: { entries: [{ action: 'pin_change' }, { action: 'balance_adjustment' }], next: null },
    });
    expect(await codeOf(await ana.tap({ shortcut: 'activity', before: 'abc' }))).toBe(
      'INVALID_REQUEST',
    );
    expect(await codeOf(await admin.tap({ shortcut: 'activity' }))).toBe('INVALID_REQUEST');
  });

  it('rejects a cursor that is not one, and does not find who does not exist', async () => {
    const admin = await openAdmin();
    const { userId } = await wallet.createPerson();
    for (const before of ['abc', '0', '-1', '1; DROP TABLE users']) {
      const response = await admin.tap({ shortcut: 'admin_activity', userId, before });
      expect(await codeOf(response)).toBe('INVALID_REQUEST');
    }
    expect(await codeOf(await admin.tap({ shortcut: 'admin_person' }))).toBe('INVALID_REQUEST');
    const missing = await admin.tap({ shortcut: 'admin_person', userId: randomUUID() });
    expect(await missing.text()).toContain('error_notice');
  });

  it('the audit of the superuser includes their own PIN, without an account', async () => {
    const admin = await openAdmin();
    const rows = await wallet.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.actorUserId, admin.person.userId), eq(auditLog.action, 'pin_change')));
    expect(rows).toMatchObject([{ accountId: null }]);
  });
});
