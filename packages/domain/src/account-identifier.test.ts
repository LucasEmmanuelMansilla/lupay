import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Cbu, Cvu, generateIdentifier, parseAccountIdentifier } from './account-identifier.ts';
import { unwrap } from './test-support.ts';

const digits = (length: number) =>
  fc
    .array(fc.integer({ min: 0, max: 9 }), { minLength: length, maxLength: length })
    .map((d) => d.join(''));

const cvu = fc
  .tuple(digits(4), digits(12))
  .map(([pspCode, customer]) => unwrap(Cvu.create({ pspCode, customer })));
const cbu = fc
  .tuple(
    digits(3).filter((entity) => entity !== '000'),
    digits(4),
    digits(13),
  )
  .map(([entity, branch, account]) => unwrap(Cbu.create({ entity, branch, account })));

describe('CVU and CBU', () => {
  it('accepts the reference numbers from the specification', () => {
    expect(unwrap(Cvu.parse('0009999000000000000420')).value).toBe('0009999000000000000420');
    expect(unwrap(Cbu.parse('9990001800000000000420')).value).toBe('9990001800000000000420');
    expect(unwrap(Cvu.create({ pspCode: '9999', customer: '000000000042' })).value).toBe(
      '0009999000000000000420',
    );
  });

  it('parses every generated identifier back to its own kind', async () => {
    await fc.assert(
      fc.property(fc.oneof(cvu, cbu), (identifier) => {
        const parsed = unwrap(parseAccountIdentifier(identifier.value));
        expect(parsed.kind).toBe(identifier.kind);
        expect(parsed.value).toBe(identifier.value);
      }),
    );
  });

  it('detects any single wrong digit', async () => {
    await fc.assert(
      fc.property(
        fc.oneof(cvu, cbu),
        fc.integer({ min: 0, max: 21 }),
        fc.integer({ min: 1, max: 9 }),
        ({ value }, position, shift) => {
          const wrong = (Number(value.charAt(position)) + shift) % 10;
          const altered = value.slice(0, position) + wrong.toString() + value.slice(position + 1);
          expect(parseAccountIdentifier(altered).ok).toBe(false);
        },
      ),
      { numRuns: 2000 },
    );
  });

  it('generates a valid one of the kind that was asked for, with fictional codes', () => {
    const digitsOf = (length: number) => '42'.padStart(length, '0');
    expect(unwrap(generateIdentifier('cvu', digitsOf)).value).toBe('0009999000000000000420');
    expect(unwrap(generateIdentifier('cbu', digitsOf)).value).toBe('9990001800000000000420');
  });

  it('does not accept one kind as the other', () => {
    expect(Cbu.parse('0009999000000000000420').ok).toBe(false);
    expect(Cvu.parse('9990001800000000000420').ok).toBe(false);
  });

  it('rejects an entity 000 CBU and a CVU whose second block does not start with zero', () => {
    expect(Cbu.create({ entity: '000', branch: '0001', account: '0000000000042' }).ok).toBe(false);
    // Valid check digits, but the reserved zero is a one.
    expect(Cvu.parse('0009999010000000000007').ok).toBe(false);
  });

  it.each(['', '123', '0009999000000000000420 ', '٠'.repeat(22), '0'.repeat(23)])(
    'rejects %j',
    (text) => {
      expect(parseAccountIdentifier(text)).toEqual({
        ok: false,
        error: { code: 'INVALID_IDENTIFIER' },
      });
    },
  );

  it.each([
    { pspCode: '999', customer: '000000000042' },
    { pspCode: '9999', customer: '42' },
    { pspCode: 'abcd', customer: '000000000042' },
  ])('refuses to build a CVU from %j', (parts) => {
    expect(Cvu.create(parts).ok).toBe(false);
  });

  it('masks everything but the last four digits', () => {
    expect(unwrap(Cvu.parse('0009999000000000000420')).masked()).toBe('•••• 0420');
    expect(unwrap(Cbu.parse('9990001800000000000420')).masked()).toBe('•••• 0420');
  });
});
