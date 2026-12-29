import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Alias } from './alias.ts';
import { unwrap } from './test-support.ts';

describe('Alias', () => {
  it('is case-insensitive and normalization is idempotent', async () => {
    await fc.assert(
      fc.property(fc.stringMatching(/^[a-zA-Z0-9.-]{6,20}$/), (text) => {
        const alias = Alias.parse(text);
        expect(alias).toEqual(Alias.parse(text.toLowerCase()));
        if (alias.ok) {
          expect(Alias.parse(alias.value.value)).toEqual(alias);
        }
      }),
    );
  });

  it.each(['sol.rio.pan', 'abcdef', 'a'.repeat(20), 'juli-2026', 'revisa.todo', 'computadora'])(
    'accepts %j',
    (text) => {
      expect(unwrap(Alias.parse(text)).value).toBe(text);
    },
  );

  it.each([
    'abcde',
    'a'.repeat(21),
    'año.nuevo',
    'sol rio',
    'canción',
    'sol_rio',
    'sol.rio\n',
    '\u212Aiosco.sol',
  ])('rejects the format of %j', (text) => {
    expect(Alias.parse(text)).toEqual({ ok: false, error: { code: 'ALIAS_INVALID' } });
  });

  it.each([
    'lupay.soporte',
    'banco.central',
    'LUPAY.juan',
    'lu.pay.ayuda',
    'sol.visa.rio',
    'l-u-p-a-y',
  ])('does not allow the misleading alias %j', (text) => {
    expect(Alias.parse(text)).toEqual({ ok: false, error: { code: 'ALIAS_NOT_ALLOWED' } });
  });

  it('always generates a valid alias of three words', async () => {
    const fraction = fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true });
    await fc.assert(
      fc.property(fc.tuple(fraction, fraction, fraction), (fractions) => {
        const pending = [...fractions];
        const alias = Alias.generate((length) => Math.floor((pending.shift() ?? 0) * length));
        expect(alias.value.split('.')).toHaveLength(3);
        expect(Alias.parse(alias.value)).toEqual({ ok: true, value: alias });
      }),
      { numRuns: 2000 },
    );
  });
});
