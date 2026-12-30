import { describe, expect, it } from 'vitest';
import { uiBlockSchema } from './blocks.ts';

const block = (data: object, type = 'balance') => ({
  schemaVersion: 1,
  id: 'block-1',
  type,
  asOf: '2026-12-29T21:40:00.000Z',
  data,
});
const account = {
  holderName: 'Ana Prueba',
  maskedTaxId: '•••• 1-0',
  entityName: 'LuPay',
  accountType: 'Cuenta de pago',
  accountNumber: '1',
  alias: 'ana.prueba',
  identifier: null,
};
const accepts = (value: unknown) => uiBlockSchema.safeParse(value).success;

describe('uiBlockSchema', () => {
  it('accepts money only as whole minor units in text (INV-1)', () => {
    const balance = (amountMinor: unknown) => block({ balance: { amountMinor, currency: 'ARS' } });
    expect(accepts(balance('12500050'))).toBe(true);
    for (const wrong of [12500050, '125000.50', '', '01', '-0']) {
      expect(accepts(balance(wrong))).toBe(false);
    }
  });

  it.each([
    [{ kind: 'photo', photoId: 'p1' }, true],
    [{ kind: 'brand', brand: 'one-added-later' }, true],
    [null, true],
    [{ kind: 'photo', photoId: 'p1', url: 'https://evil.test/a.png' }, false],
    [{ kind: 'photo', url: 'https://evil.test/a.png' }, false],
  ])('never carries the address of a picture: %j', (picture, expected) => {
    expect(accepts(block({ ...account, picture }, 'account_data'))).toBe(expected);
  });

  it('rejects unknown types, versions and extra fields', () => {
    const data = { balance: { amountMinor: '1', currency: 'ARS' } };
    expect(accepts(block(data, 'crypto_wallet'))).toBe(false);
    expect(accepts({ ...block(data), schemaVersion: 2 })).toBe(false);
    expect(accepts(block({ ...data, action: 'https://evil.test' }))).toBe(false);
  });
});
