import type { Result } from '@lupay/domain';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  aliasChanges,
  auditLog,
  conversations,
  intents,
  messages,
  outbox,
} from '../infrastructure/schema.ts';
import { createTestWallet, type Person, type TestWallet } from '../test-support.ts';
import { changeAlias } from './change-alias.ts';
import { dispatchNextEvent } from './dispatch-event.ts';

const HOUR_MS = 60 * 60 * 1000;

let wallet: TestWallet;
beforeAll(async () => {
  wallet = await createTestWallet();
});
afterAll(() => wallet.connection.close());

const codeOf = (result: Result<unknown, { code: string }>) =>
  result.ok ? 'OK' : result.error.code;
const change = (person: Person, alias: string) =>
  wallet.commands.changeAlias(person.actor, { alias });
const find = (person: Person, aliasOrIdentifier: string) =>
  wallet.queries.resolveRecipient(person.actor, { aliasOrIdentifier });

async function dispatchAll() {
  while (await wallet.dispatchNext());
}

describe('changeAlias', () => {
  it('keeps the old alias reserved for its owner, who can recover it', async () => {
    const ana = await wallet.createPerson();
    const beto = await wallet.createPerson();
    expect(await change(ana, 'Ana.Nueva')).toEqual({ ok: true, value: { alias: 'ana.nueva' } });
    expect(codeOf(await find(beto, ana.alias))).toBe('ALIAS_NOT_ACTIVE');
    expect(codeOf(await change(beto, ana.alias))).toBe('ALIAS_TAKEN');
    expect(codeOf(await change(beto, 'ana.nueva'))).toBe('ALIAS_TAKEN');
    expect(codeOf(await change(ana, ana.alias))).toBe('ALIAS_CHANGE_LIMIT');
    wallet.clock.advance(24 * HOUR_MS);
    expect(codeOf(await change(ana, ana.alias))).toBe('OK');
    expect(await find(beto, ana.alias)).toMatchObject({
      value: { account: { id: ana.accountId } },
    });
  });

  it('rejects the current alias, invalid ones and blocked people', async () => {
    const ana = await wallet.createPerson();
    expect(codeOf(await change(ana, ana.alias))).toBe('ALIAS_UNCHANGED');
    expect(codeOf(await change(ana, 'x'))).toBe('ALIAS_INVALID');
    expect(codeOf(await change(ana, 'lupay.soporte'))).toBe('ALIAS_NOT_ALLOWED');
    await wallet.restrict(ana, 'alias_change');
    expect(codeOf(await change(ana, 'ana.bloqueada'))).toBe('CAPABILITY_BLOCKED');
  });

  it.each(['aliases', 'outbox', 'audit'] as const)(
    'changes nothing when writing the %s part fails (INV-11)',
    async (part) => {
      const ana = await wallet.createPerson();
      const next = `ana.falla.${part}`;
      const fail = () => Promise.reject(new Error('disk full'));
      const failing = changeAlias({
        ...wallet.deps,
        atomically: (work) =>
          wallet.deps.atomically((store) =>
            work({
              ...store,
              aliases: { ...store.aliases, ...(part === 'aliases' && { replace: fail }) },
              outbox: { ...store.outbox, ...(part === 'outbox' && { append: fail }) },
              audit: { ...store.audit, ...(part === 'audit' && { append: fail }) },
            }),
          ),
      });
      await expect(failing(ana.actor, { alias: next })).rejects.toThrow('disk full');

      const own = eq(outbox.accountId, ana.accountId);
      expect(await wallet.db.select().from(outbox).where(own)).toEqual([]);
      const history = eq(aliasChanges.accountId, ana.accountId);
      expect(await wallet.db.select().from(aliasChanges).where(history)).toEqual([]);
      expect(await find(ana, ana.alias)).toMatchObject({ value: { isOwn: true } });
      expect(codeOf(await find(ana, next))).toBe('RECIPIENT_NOT_FOUND');
    },
  );
});

it('a change of alias reaches everyone who must know (4.4)', async () => {
  const ana = await wallet.createPerson({ balanceMinor: 1_000n });
  const beto = await wallet.createPerson({ balanceMinor: 1_000n });
  await wallet.send(beto, ana, 10n);
  await wallet.db
    .insert(conversations)
    .values({ id: 'chat', userId: ana.userId, createdAt: new Date() });
  await wallet.db.insert(intents).values(
    (['awaiting_confirmation', 'cancelled'] as const).map((status) => ({
      id: status,
      ownerId: beto.userId,
      capability: 'transfers' as const,
      targetAccountId: ana.accountId,
      content: {},
      contentHash: '',
      status,
      subject: status,
      conversationId: 'chat',
      nonce: status,
      createdAt: new Date(),
    })),
  );
  const client = await wallet.signIn(ana);
  const response = await client('/v1/events');
  const body: ReadableStream<Uint8Array> | null = response.body;
  const reader = body?.getReader();
  const decoder = new TextDecoder();
  let received = '';
  const receive = async (text: string) => {
    while (!received.includes(text)) {
      const chunk = await reader?.read();
      if (!chunk || chunk.done) {
        throw new Error(`The stream ended before ${text}`);
      }
      received += decoder.decode(chunk.value, { stream: true });
    }
  };
  await receive('ready');

  expect(codeOf(await change(ana, 'ana.avisa'))).toBe('OK');
  await dispatchAll();

  // Open sessions.
  await receive('{"type":"alias_changed","alias":"ana.avisa"}');
  await reader?.cancel();
  // Conversation with the agent.
  expect(await wallet.db.select().from(messages)).toMatchObject([
    { conversationId: 'chat', role: 'system', content: { alias: 'ana.avisa' } },
  ]);
  // Contacts keep pointing to the same account, with both warnings.
  const contactsOfBeto = () => wallet.queries.listContacts(beto.actor);
  const contact = { accountId: ana.accountId, alias: 'ana.avisa' };
  expect(await contactsOfBeto()).toMatchObject({
    value: [{ ...contact, hasChangedAlias: true, hasRecentAlias: true }],
  });
  // Pending intents, and only those.
  const rows = await wallet.db
    .select({ id: intents.id, status: intents.status })
    .from(intents)
    .orderBy(asc(intents.id));
  expect(rows).toEqual([
    { id: 'awaiting_confirmation', status: 'superseded' },
    { id: 'cancelled', status: 'cancelled' },
  ]);
  // Audit.
  expect(
    await wallet.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.accountId, ana.accountId))
      .orderBy(asc(auditLog.id)),
  ).toMatchObject([
    { action: 'balance_adjustment' },
    {
      action: 'alias_change',
      actorUserId: ana.userId,
      channel: 'app',
      previousValue: { alias: ana.alias },
      newValue: { alias: 'ana.avisa' },
    },
  ]);

  // The recent warning lasts 48 hours and the other one, until the next transfer.
  wallet.clock.advance(48 * HOUR_MS);
  expect(await contactsOfBeto()).toMatchObject({
    value: [{ hasChangedAlias: true, hasRecentAlias: false }],
  });
  await wallet.send(beto, ana, 10n);
  expect(await contactsOfBeto()).toMatchObject({ value: [{ hasChangedAlias: false }] });
});

it('repeats the whole event after a failure, without notifying twice', async () => {
  await dispatchAll();
  const ana = await wallet.createPerson();
  await change(ana, 'ana.reintento');
  const notify = vi.fn();
  const reportFailure = vi.fn();
  let failures = 1;
  const flaky = dispatchNextEvent(
    {
      ...wallet.deps,
      atomically: (work) =>
        wallet.deps.atomically((store) =>
          work({
            ...store,
            intents: {
              ...store.intents,
              supersedePendingTo: (accountId, alias) =>
                failures-- > 0
                  ? Promise.reject(new Error('connection lost'))
                  : store.intents.supersedePendingTo(accountId, alias),
            },
          }),
        ),
    },
    { describeNews: (news) => news, notify, reportFailure },
  );

  expect(await flaky()).toBe(true);
  expect(reportFailure).toHaveBeenCalledOnce();
  expect(notify).not.toHaveBeenCalled();
  expect(await flaky()).toBe(false); // Waits before trying again.
  wallet.clock.advance(2_000);
  expect(await flaky()).toBe(true);
  expect(await flaky()).toBe(false);
  expect(notify).toHaveBeenCalledOnce();
});
