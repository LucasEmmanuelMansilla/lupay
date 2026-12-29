import { randomUUID } from 'node:crypto';
import type { Result } from '@lupay/domain';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { findBrokenAuditRow } from '../infrastructure/audit-log.ts';
import { createTestWallet, SERVER_URL, type TestWallet } from '../test-support.ts';

// PGlite has a single connection, so locally these only prove that the rules hold in a queue. The
// real test runs in CI, against a PostgreSQL server.

let wallet: TestWallet;
beforeAll(async () => {
  wallet = await createTestWallet();
});
afterAll(() => wallet.connection.close());

const times = <T>(count: number, run: (index: number) => Promise<T>) =>
  Promise.all(Array.from({ length: count }, (_, index) => run(index)));

function countByCode(results: readonly Result<unknown, { readonly code: string }>[]) {
  const counts: Record<string, number> = {};
  for (const result of results) {
    const code = result.ok ? 'OK' : result.error.code;
    counts[code] = (counts[code] ?? 0) + 1;
  }
  return counts;
}

it('CI always uses a real PostgreSQL server', () => {
  expect(Boolean(process.env['CI']) && !SERVER_URL).toBe(false);
});

it('100 simultaneous transfers never leave the account below zero (INV-4)', async () => {
  const ana = await wallet.createPerson({ balanceMinor: 1_050n });
  const beto = await wallet.createPerson();
  const results = await times(100, () => wallet.send(ana, beto, 100n));
  expect(countByCode(results)).toEqual({ OK: 10, INSUFFICIENT_FUNDS: 90 });
  expect(await wallet.balanceOf(ana)).toBe(50n);
  expect(await wallet.balanceOf(beto)).toBe(1_000n);
  expect(await findBrokenAuditRow(wallet.db)).toBeNull();
});

it('the same request sent 20 times at once moves the money once (INV-5)', async () => {
  const ana = await wallet.createPerson({ balanceMinor: 1_000n });
  const beto = await wallet.createPerson();
  const results = await times(20, () => wallet.send(ana, beto, 100n, { key: 'same' }));
  expect(countByCode(results)).toEqual({ OK: 20 });
  expect(new Set(results.map((result) => (result.ok ? result.value.transactionId : ''))).size).toBe(
    1,
  );
  expect(await wallet.balanceOf(ana)).toBe(900n);
});

it('people sending money to each other at once do not block each other', async () => {
  const ana = await wallet.createPerson({ balanceMinor: 5_000n });
  const beto = await wallet.createPerson({ balanceMinor: 5_000n });
  const results = await times(60, (i) =>
    i % 2 === 0 ? wallet.send(ana, beto, 7n) : wallet.send(beto, ana, 7n),
  );
  expect(countByCode(results)).toEqual({ OK: 60 });
  expect(await wallet.balanceOf(ana)).toBe(5_000n);
});

it('a bill is paid once even with simultaneous requests', async () => {
  const ana = await wallet.createPerson({ balanceMinor: 1_000n });
  const bill = await wallet.createBill(ana, 100n);
  const results = await times(10, () =>
    wallet.commands.payBill(ana.actor, { ...bill, idempotencyKey: randomUUID() }),
  );
  expect(countByCode(results)).toEqual({ OK: 1, BILL_ALREADY_PAID: 9 });
  expect(await wallet.balanceOf(ana)).toBe(900n);
});

it('only one person gets an alias that many want at once', async () => {
  const people = [];
  for (let i = 0; i < 8; i++) {
    people.push(await wallet.createPerson());
  }
  const results = await Promise.all(
    people.map(({ actor }) => wallet.commands.changeAlias(actor, { alias: 'muy.deseado' })),
  );
  expect(countByCode(results)).toEqual({ OK: 1, ALIAS_TAKEN: 7 });
});

it('each event is processed once with several workers', async () => {
  while (await wallet.dispatchNext());
  const people = [];
  for (let i = 0; i < 6; i++) {
    people.push(await wallet.createPerson());
  }
  await Promise.all(
    people.map(({ actor }, i) =>
      wallet.commands.changeAlias(actor, { alias: `trabajo.${String(i)}` }),
    ),
  );
  let processed = 0;
  await times(4, async () => {
    while (await wallet.dispatchNext()) {
      processed += 1;
    }
  });
  expect(processed).toBe(6);
});
