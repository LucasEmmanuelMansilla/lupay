import { expect, it } from 'vitest';
import { createStore } from '../infrastructure/store.ts';
import { openTestDatabase, TEST_PASSWORD } from '../test-support.ts';
import { seedDemo } from './seed-demo.ts';

const now = Date.parse('2027-01-15T15:00:00Z');

async function seedAndSummarize() {
  const { db, close } = await openTestDatabase();
  const { emails } = await seedDemo(db, { now, password: TEST_PASSWORD });
  const { ledger, bills, contacts } = createStore(db);
  const julieta = 'account-julieta';
  const summary = {
    emails,
    balance: await ledger.balanceOf(julieta),
    movements: await ledger.movements(julieta, { before: null, limit: 50 }),
    bills: await bills.ofAccount(julieta),
    contacts: await contacts.ofAccount(julieta),
  };
  await expect(seedDemo(db, { now, password: TEST_PASSWORD })).rejects.toThrow('already has');
  await close();
  return summary;
}

it('creates the same people, money and bills every time, and only once', async () => {
  const [first, second] = await Promise.all([seedAndSummarize(), seedAndSummarize()]);
  expect(first).toEqual(second);
  expect(first.balance.minor).toBe(688_300_00n);
  expect(first.movements).toHaveLength(5);
  expect(first.bills).toHaveLength(3);
  expect(first.contacts[0]?.account.holderName).toBe('Tomás Quiroga');
});
