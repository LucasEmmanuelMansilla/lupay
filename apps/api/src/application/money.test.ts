import { Money, TransferNote, type Result } from '@lupay/domain';
import * as fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestWallet, type TestWallet } from '../test-support.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

let wallet: TestWallet;
beforeAll(async () => {
  wallet = await createTestWallet();
});
afterAll(() => wallet.connection.close());

const codeOf = (result: Result<unknown, { code: string }>) =>
  result.ok ? 'OK' : result.error.code;

function note(text: string): TransferNote {
  const parsed = TransferNote.parse(text);
  return parsed.ok ? parsed.value : TransferNote.empty;
}

describe('transfer', () => {
  it('moves the money and both people see it, with the data of that moment', async () => {
    const ana = await wallet.createPerson({ balanceMinor: 1_000n });
    const beto = await wallet.createPerson();
    expect(codeOf(await wallet.send(ana, beto, 300n, { note: note('Café') }))).toBe('OK');
    expect(await wallet.balanceOf(ana)).toBe(700n);
    expect(await wallet.balanceOf(beto)).toBe(300n);

    await wallet.commands.changeAlias(ana.actor, { alias: 'nuevo.alias.ana' });
    const page = { before: null, limit: 10 };
    expect(await wallet.queries.listMovements(beto.actor, page)).toMatchObject({
      value: {
        movements: [
          {
            amount: Money.ofMinor(300n),
            note: 'Café',
            counterparty: { holderName: ana.name, alias: ana.alias },
          },
        ],
      },
    });
  });

  it('is undone completely when a rule rejects it', async () => {
    const ana = await wallet.createPerson({ balanceMinor: 100n });
    const beto = await wallet.createPerson();
    expect(await wallet.send(ana, beto, 101n)).toEqual({
      ok: false,
      error: { code: 'INSUFFICIENT_FUNDS', missing: Money.ofMinor(1n) },
    });
    expect(codeOf(await wallet.send(ana, ana, 1n))).toBe('ACCOUNT_IS_OWN');
    expect(codeOf(await wallet.send(ana, beto, 0n))).toBe('INVALID_AMOUNT');
    expect(codeOf(await wallet.send(ana, { accountId: 'nobody' }, 1n))).toBe('RECIPIENT_NOT_FOUND');
    expect(codeOf(await wallet.send(ana, { accountId: 'system:adjustments' }, 1n))).toBe(
      'RECIPIENT_NOT_FOUND',
    );
    expect(await wallet.balanceOf(ana)).toBe(100n);
  });

  it('returns the first result when the request is repeated (INV-5)', async () => {
    const ana = await wallet.createPerson({ balanceMinor: 100n });
    const beto = await wallet.createPerson({ balanceMinor: 100n });
    const first = await wallet.send(ana, beto, 100n, { key: 'k' });
    expect(await wallet.send(ana, beto, 100n, { key: 'k' })).toEqual(first);
    expect(await wallet.balanceOf(ana)).toBe(0n);

    expect(codeOf(await wallet.send(ana, beto, 99n, { key: 'k' }))).toBe('IDEMPOTENCY_CONFLICT');
    const other = { key: 'k', note: note('otra') };
    expect(codeOf(await wallet.send(ana, beto, 100n, other))).toBe('IDEMPOTENCY_CONFLICT');
    // The same key used by another person is another operation.
    expect(codeOf(await wallet.send(beto, ana, 50n, { key: 'k' }))).toBe('OK');
  });

  it('applies the daily limit by Argentine day, without counting bills', async () => {
    const ana = await wallet.createPerson({ balanceMinor: 900_000_000n });
    const beto = await wallet.createPerson();
    // 23:59:59 in Argentina.
    const lastSecond = Date.parse('2027-03-11T02:59:59Z');
    wallet.clock.set(lastSecond - DAY_MS / 2);
    const bill = await wallet.createBill(ana, 100_000_000n);
    const paid = await wallet.commands.payBill(ana.actor, { ...bill, idempotencyKey: 'bill' });
    expect(codeOf(paid)).toBe('OK');
    for (let i = 0; i < 3; i++) {
      expect(codeOf(await wallet.send(ana, beto, 100_000_000n))).toBe('OK');
    }
    wallet.clock.set(lastSecond);
    expect(await wallet.send(ana, beto, 1n)).toMatchObject({
      error: { code: 'TRANSFER_LIMIT_EXCEEDED', limit: 'daily', available: Money.zero },
    });
    wallet.clock.advance(1000);
    expect(codeOf(await wallet.send(ana, beto, 1n))).toBe('OK');
    expect(await wallet.queries.getLimits(ana.actor)).toMatchObject({
      value: { remainingToday: Money.ofMinor(299_999_999n) },
    });
  });

  it.each(['transfers', 'all'] as const)(
    'is rejected with %s blocked, but the account still receives',
    async (scope) => {
      const ana = await wallet.createPerson({ balanceMinor: 100n });
      const beto = await wallet.createPerson({ balanceMinor: 100n });
      await wallet.restrict(ana, scope);
      expect(codeOf(await wallet.send(ana, beto, 1n))).toBe('CAPABILITY_BLOCKED');
      expect(codeOf(await wallet.send(beto, ana, 1n))).toBe('OK');
    },
  );

  it('never creates, loses or overdraws money, whatever the sequence', async () => {
    const people = [
      await wallet.createPerson({ balanceMinor: 500n }),
      await wallet.createPerson({ balanceMinor: 200n }),
      await wallet.createPerson(),
    ];
    const person = fc.constantFrom(...people);
    const attempt = fc.record({
      from: person,
      to: person,
      amount: fc.bigInt({ min: -5n, max: 400n }),
      key: fc.constantFrom('a', 'b', 'c', 'd', 'e', 'f'),
    });
    await fc.assert(
      fc.property(fc.array(attempt, { maxLength: 6 }), async (attempts) => {
        for (const { from, to, amount, key } of attempts) {
          await wallet.send(from, to, amount, { key: `${key}-${String(amount)}` });
        }
        const balances = await Promise.all(people.map(wallet.balanceOf));
        expect(balances.reduce((sum, balance) => sum + balance)).toBe(700n);
        expect(balances.every((balance) => balance >= 0n)).toBe(true);
      }),
      { numRuns: 30 },
    );
  });
});

describe('payBill', () => {
  it('charges once and marks the bill as paid', async () => {
    const ana = await wallet.createPerson({ balanceMinor: 1_000n });
    const bill = await wallet.createBill(ana, 400n);
    const { payBill } = wallet.commands;
    const first = await payBill(ana.actor, { ...bill, idempotencyKey: 'x' });
    expect(codeOf(first)).toBe('OK');
    expect(await payBill(ana.actor, { ...bill, idempotencyKey: 'x' })).toEqual(first);
    const again = await payBill(ana.actor, { ...bill, idempotencyKey: 'y' });
    expect(codeOf(again)).toBe('BILL_ALREADY_PAID');
    expect(await wallet.balanceOf(ana)).toBe(600n);
    expect(await wallet.queries.listBills(ana.actor)).toMatchObject({
      value: [{ status: 'paid', amount: Money.ofMinor(400n) }],
    });
  });

  it('rejects an amount that is no longer the one due', async () => {
    const ana = await wallet.createPerson({ balanceMinor: 1_000n });
    const bill = await wallet.createBill(ana, 400n);
    wallet.clock.advance(2 * DAY_MS);
    const request = { ...bill, idempotencyKey: 'x' };
    expect(codeOf(await wallet.commands.payBill(ana.actor, request))).toBe('INVALID_AMOUNT');
    const late = { ...request, amount: Money.ofMinor(500n) };
    expect(codeOf(await wallet.commands.payBill(ana.actor, late))).toBe('OK');
  });

  it('rejects bills of another person, blocked people and missing funds', async () => {
    const ana = await wallet.createPerson({ balanceMinor: 1_000n });
    const beto = await wallet.createPerson({ balanceMinor: 399n });
    const billOfAna = { ...(await wallet.createBill(ana, 400n)), idempotencyKey: 'x' };
    const billOfBeto = { ...(await wallet.createBill(beto, 400n)), idempotencyKey: 'x' };
    const { payBill } = wallet.commands;
    expect(codeOf(await payBill(beto.actor, billOfAna))).toBe('BILL_NOT_FOUND');
    expect(codeOf(await payBill(beto.actor, billOfBeto))).toBe('INSUFFICIENT_FUNDS');
    await wallet.restrict(ana, 'bill_payments');
    expect(codeOf(await payBill(ana.actor, billOfAna))).toBe('CAPABILITY_BLOCKED');
  });
});
