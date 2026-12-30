import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Money } from './money.ts';
import { unwrap } from './test-support.ts';

const money = fc
  .bigInt({ min: -(10n ** 18n), max: 10n ** 18n })
  .map((minor) => Money.ofMinor(minor));

describe('Money', () => {
  it('survives a JSON round trip without losing a cent (INV-1)', async () => {
    await fc.assert(
      fc.property(money, (amount) => {
        const wire: unknown = JSON.parse(JSON.stringify(amount));
        expect(unwrap(Money.fromJSON(wire)).minor).toBe(amount.minor);
      }),
    );
  });

  it('adds and subtracts as inverse operations beyond the safe integer range', async () => {
    await fc.assert(
      fc.property(money, money, (a, b) => {
        expect(a.plus(b).minus(b).equals(a)).toBe(true);
        expect(a.plus(b).equals(b.plus(a))).toBe(true);
        expect(a.plus(a.negated()).equals(Money.zero)).toBe(true);
      }),
    );
  });

  it('writes every amount as a decimal that reads back the same', async () => {
    await fc.assert(
      fc.property(fc.bigInt({ min: 1n, max: 10n ** 15n }), (minor) => {
        const text = Money.ofMinor(minor).toDecimal();
        expect(text).toMatch(/^\d+\.\d{2}$/);
        expect(unwrap(Money.parseDecimal(text)).minor).toBe(minor);
        expect(Money.ofMinor(-minor).toDecimal()).toBe(`-${text}`);
      }),
    );
    expect(Money.ofMinor(5n).toDecimal()).toBe('0.05');
  });

  it('parses every decimal amount to its exact cents', async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 15n }),
        fc.integer({ min: 0, max: 99 }),
        (units, cents) => {
          const text = `${units.toString()}.${cents.toString().padStart(2, '0')}`;
          expect(unwrap(Money.parseDecimal(text)).minor).toBe(units * 100n + BigInt(cents));
        },
      ),
    );
  });

  it.each([
    ['50000', 5_000_000n],
    ['0.5', 50n],
    ['12.34', 1234n],
  ])('reads %s', (text, minor) => {
    expect(unwrap(Money.parseDecimal(text)).minor).toBe(minor);
  });

  it.each(['', '-1', '1,50', '1.234', '1e3', '.5', '5.', ' 5', '0x10', '٥', '1'.repeat(17)])(
    'rejects the decimal %j',
    (text) => {
      expect(Money.parseDecimal(text)).toEqual({ ok: false, error: { code: 'INVALID_AMOUNT' } });
    },
  );

  it.each([
    null,
    'x',
    {},
    { amountMinor: 100, currency: 'ARS' },
    { amountMinor: '100' },
    { amountMinor: '100', currency: 'USD' },
    { amountMinor: '1.5', currency: 'ARS' },
    { amountMinor: '-0', currency: 'ARS' },
    { amountMinor: '007', currency: 'ARS' },
  ])('rejects the JSON value %j', (value) => {
    expect(Money.fromJSON(value).ok).toBe(false);
  });

  it('compares amounts', () => {
    const one = Money.ofMinor(1n);
    expect(one.isGreaterThan(Money.zero)).toBe(true);
    expect(Money.zero.isGreaterThan(one)).toBe(false);
    expect(one.isPositive()).toBe(true);
    expect(Money.zero.isPositive()).toBe(false);
    expect(one.negated().isNegative()).toBe(true);
    expect(Money.zero.isNegative()).toBe(false);
  });
});
