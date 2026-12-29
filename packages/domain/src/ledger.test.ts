import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ADJUSTMENTS_ACCOUNT_ID, Ledger, LedgerTransaction, type LedgerEntry } from './ledger.ts';
import { Money } from './money.ts';
import { unwrap } from './test-support.ts';

const pesos = (minor: number) => Money.ofMinor(BigInt(minor));

function move(id: string, from: string, to: string, minor: number, idempotencyKey = `key-${id}`) {
  return unwrap(
    LedgerTransaction.create({
      id,
      idempotencyKey,
      kind: 'transfer',
      occurredAt: 0,
      entries: [
        { accountId: from, amount: pesos(-minor) },
        { accountId: to, amount: pesos(minor) },
      ],
    }),
  );
}

const reversalOf = (transaction: LedgerTransaction, id: string) =>
  transaction.reversedBy({ id, idempotencyKey: `key-${id}`, occurredAt: 1 });

const post = (ledger: Ledger, transaction: LedgerTransaction) =>
  unwrap(ledger.post(transaction)).ledger;
const funded = post(Ledger.empty, move('fund', ADJUSTMENTS_ACCOUNT_ID, 'ana', 1000));

const USERS = ['ana', 'beto', 'caro'];
const ACCOUNTS = [ADJUSTMENTS_ACCOUNT_ID, ...USERS];
const operation = fc
  .record({
    accounts: fc.shuffledSubarray(ACCOUNTS, { minLength: 2, maxLength: 2 }),
    minor: fc.integer({ min: 1, max: 5000 }),
    key: fc.integer({ min: 0, max: 40 }),
    reverse: fc.boolean(),
  })
  .map(({ accounts: [from = '', to = ''], ...rest }) => ({ from, to, ...rest }));

describe('Ledger properties', () => {
  it('keeps the total at zero, users non-negative and history intact after any operations', async () => {
    await fc.assert(
      fc.property(fc.array(operation, { maxLength: 40 }), (operations) => {
        let ledger = funded;
        operations.forEach(({ from, to, minor, key, reverse }, i) => {
          const id = `tx-${i.toString()}`;
          const target = ledger.transactions[key % ledger.transactions.length];
          const transaction =
            reverse && target
              ? reversalOf(target, id)
              : move(id, from, to, minor, `shared-${key.toString()}`);
          const before = ledger.transactions;
          const result = ledger.post(transaction);
          if (result.ok) {
            ledger = result.value.ledger;
          }
          expect(ledger.transactions.slice(0, before.length)).toEqual(before);
        });
        const total = ACCOUNTS.reduce((sum, id) => sum.plus(ledger.balanceOf(id)), Money.zero);
        expect(total.minor).toBe(0n);
        expect(USERS.filter((id) => ledger.balanceOf(id).isNegative())).toEqual([]);
      }),
      { numRuns: 300 },
    );
  });

  it('accepts entries only when they sum to zero (INV-2)', async () => {
    const entries = fc.uniqueArray(
      fc.record({
        accountId: fc.constantFrom('a', 'b', 'c', 'd'),
        amount: fc.integer({ min: -3, max: 3 }).map(pesos),
      }),
      { minLength: 2, selector: ({ accountId }) => accountId },
    );
    await fc.assert(
      fc.property(entries, (generated) => {
        const sum = generated.reduce((total, { amount }) => total + amount.minor, 0n);
        const hasZero = generated.some(({ amount }) => amount.minor === 0n);
        const result = LedgerTransaction.create({
          id: 't',
          idempotencyKey: 'k',
          kind: 'transfer',
          occurredAt: 0,
          entries: generated,
        });
        expect(result.ok).toBe(sum === 0n && !hasZero);
      }),
      { numRuns: 1000 },
    );
  });
});

describe('Ledger', () => {
  it.each<[string, LedgerEntry[]]>([
    ['no entries', []],
    [
      'a repeated account',
      [
        { accountId: 'a', amount: pesos(1) },
        { accountId: 'a', amount: pesos(-1) },
      ],
    ],
  ])('rejects a transaction with %s', (_name, entries) => {
    expect(
      LedgerTransaction.create({
        id: 't',
        idempotencyKey: 'k',
        kind: 'transfer',
        occurredAt: 0,
        entries,
      }),
    ).toEqual({ ok: false, error: { code: 'TRANSACTION_UNBALANCED' } });
  });

  it('allows spending the whole balance but not one cent more', () => {
    expect(post(funded, move('all', 'ana', 'beto', 1000)).balanceOf('ana').minor).toBe(0n);
    expect(funded.post(move('more', 'ana', 'beto', 1001))).toEqual({
      ok: false,
      error: { code: 'INSUFFICIENT_FUNDS', missing: pesos(1) },
    });
  });

  it('returns the original transaction when a request is repeated (INV-5)', () => {
    const first = move('one', 'ana', 'beto', 400, 'same-key');
    const ledger = post(funded, first);
    const repeated = unwrap(ledger.post(move('two', 'ana', 'beto', 400, 'same-key')));
    expect(repeated.transaction).toBe(first);
    expect(repeated.ledger).toBe(ledger);
  });

  it('rejects a reused idempotency key with different content', () => {
    const ledger = post(funded, move('one', 'ana', 'beto', 400, 'same-key'));
    for (const other of [
      move('two', 'ana', 'beto', 401, 'same-key'),
      move('two', 'ana', 'caro', 400, 'same-key'),
    ]) {
      expect(ledger.post(other)).toEqual({ ok: false, error: { code: 'IDEMPOTENCY_CONFLICT' } });
    }
  });

  it('rejects a repeated transaction id', () => {
    expect(funded.post(move('fund', 'ana', 'beto', 1, 'other'))).toEqual({
      ok: false,
      error: { code: 'TRANSACTION_ALREADY_EXISTS' },
    });
  });

  it('corrects a mistake once, with a reversal', () => {
    const mistake = move('mistake', 'ana', 'beto', 300);
    const reversed = post(post(funded, mistake), reversalOf(mistake, 'fix'));
    expect(reversed.balanceOf('ana').minor).toBe(1000n);
    expect(reversed.transactions).toHaveLength(3);
    expect(reversed.post(reversalOf(mistake, 'again'))).toEqual({
      ok: false,
      error: { code: 'TRANSACTION_ALREADY_REVERSED' },
    });
  });

  it('cannot reverse an unknown transaction', () => {
    expect(funded.post(reversalOf(move('ghost', 'ana', 'beto', 1), 'fix'))).toEqual({
      ok: false,
      error: { code: 'TRANSACTION_NOT_FOUND' },
    });
  });

  it('rejects a reversal whose entries do not undo the posted transaction', () => {
    const ledger = post(funded, move('one', 'ana', 'beto', 100));
    const forged = reversalOf(move('one', 'caro', 'ana', 100), 'fix');
    const inflated = reversalOf(move('one', 'ana', 'beto', 1), 'fix');
    for (const reversal of [forged, inflated]) {
      expect(ledger.post(reversal)).toEqual({ ok: false, error: { code: 'REVERSAL_MISMATCH' } });
    }
  });

  it('cannot be altered at runtime', () => {
    const [transaction] = funded.transactions;
    expect(Object.isFrozen(funded.transactions)).toBe(true);
    expect(Object.isFrozen(transaction)).toBe(true);
    expect(Object.isFrozen(transaction?.entries)).toBe(true);
    expect(Object.isFrozen(transaction?.entries[0])).toBe(true);
  });
});
