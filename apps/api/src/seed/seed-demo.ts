import { CalendarDate, Money, TransferNote } from '@lupay/domain';
import { createTestClock, demoData } from '@lupay/testing';
import { createUseCases } from '../application/use-cases.ts';
import { createDependencies } from '../composition.ts';
import type { Database } from '../infrastructure/database.ts';
import { accounts, bills, users } from '../infrastructure/schema.ts';
import { createUser, fund, openAccount } from './open-account.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const SECOND_DUE_AFTER_DAYS = 10;
const OPENED_DAYS_AGO = 40;

const userId = (key: string) => `user-${key}`;
const accountId = (key: string) => `account-${key}`;
const email = (key: string) => `${key}@lupay.test`;

/** Fills an empty database, all or nothing. It never touches one that already has people. */
export async function seedDemo(
  database: Database,
  options: { readonly now: number; readonly password: string },
): Promise<{ readonly emails: readonly string[] }> {
  const { password } = options;
  return database.transaction(async (db) => {
    if ((await db.select({ id: users.id }).from(users).limit(1)).length > 0) {
      throw new Error('The database already has users: use an empty one');
    }
    const clock = createTestClock(options.now - OPENED_DAYS_AGO * DAY_MS);
    let transactions = 0;
    const deps = {
      ...createDependencies(db, clock.now),
      newId: () => `demo-transaction-${String(++transactions).padStart(3, '0')}`,
    };
    const { transfer } = createUseCases(deps).commands;
    const now = clock.now();

    await createUser(db, {
      id: userId('admin'),
      name: 'Administración',
      email: email('admin'),
      role: 'superuser',
      password,
      now,
    });
    for (const { key, name, ...person } of demoData.people) {
      const id = userId(key);
      await createUser(db, { id, name, email: email(key), role: 'user', password, now });
      await openAccount(db, {
        ...person,
        id: accountId(key),
        kind: 'user',
        userId: id,
        holderName: name,
        now,
      });
      await fund(deps, accountId(key), person.openingBalanceMinor);
    }
    for (const { key, name, ...external } of demoData.externals) {
      await openAccount(db, {
        ...external,
        id: accountId(key),
        kind: 'external',
        holderName: name,
        now,
      });
    }
    for (const { key, name, taxId, brand } of demoData.billers) {
      await db.insert(accounts).values({
        id: accountId(key),
        kind: 'biller',
        holderName: name,
        taxId,
        entityName: 'LuPay',
        accountType: 'Cuenta de cobro',
        accountNumber: '',
        brand,
        createdAt: new Date(now),
      });
    }

    for (const { from, to, amountMinor, note, daysAgo } of demoData.transfers) {
      clock.set(options.now - daysAgo * DAY_MS);
      const parsedNote = TransferNote.parse(note);
      const result = await transfer(
        { userId: userId(from), channel: 'app' },
        {
          toAccountId: accountId(to),
          amount: Money.ofMinor(amountMinor),
          note: parsedNote.ok ? parsedNote.value : TransferNote.empty,
          idempotencyKey: `demo-${from}-${to}-${String(daysAgo)}`,
        },
      );
      if (!result.ok) {
        throw new Error(`Invalid demo transfer: ${result.error.code}`);
      }
    }

    for (const { payer, biller, amountMinor, lateMinor, dueInDays } of demoData.bills) {
      const dueAt = options.now + dueInDays * DAY_MS;
      const dueOn = CalendarDate.inArgentina(dueAt).value;
      const service = demoData.billers.find(({ key }) => key === biller)?.service;
      if (!service) {
        throw new Error(`Unknown demo biller: ${biller}`);
      }
      await db.insert(bills).values({
        id: `bill-${payer}-${biller}`,
        billerAccountId: accountId(biller),
        accountId: accountId(payer),
        service,
        period: dueOn.slice(0, 7),
        amountMinor,
        dueOn,
        lateAmountMinor: lateMinor,
        secondDueOn: CalendarDate.inArgentina(dueAt + SECOND_DUE_AFTER_DAYS * DAY_MS).value,
      });
    }
    return { emails: ['admin', ...demoData.people.map(({ key }) => key)].map(email) };
  });
}
