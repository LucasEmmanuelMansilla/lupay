import { err, ok, type Result } from './result.ts';

type AliasError = { readonly code: 'ALIAS_INVALID' | 'ALIAS_NOT_ALLOWED' };

// Checked before lowercasing: some non-ASCII letters, such as the Kelvin sign, lowercase to ASCII.
const FORMAT = /^[A-Za-z0-9.-]{6,20}$/;

/** Distinctive enough to be rejected anywhere, even when split by separators. */
const FORBIDDEN_ANYWHERE = [
  'lupay',
  'bancocentral',
  'mercadopago',
  'brubank',
  'mastercard',
  'boludo',
  'pelotudo',
];

/** Too short or common to search inside other words: "visa" is part of "revisa". */
const FORBIDDEN_WORDS = new Set([
  'admin',
  'afip',
  'anses',
  'arca',
  'banco',
  'bcra',
  'oficial',
  'puta',
  'puto',
  'soporte',
  'uala',
  'visa',
]);

/** Up to six letters each, so that three words and two dots always fit in 20 characters. */
// prettier-ignore
const WORDS = [
  'arbol', 'barco', 'bosque', 'brisa', 'campo', 'cielo', 'cobre', 'duna',
  'faro', 'flor', 'fuego', 'gato', 'hoja', 'isla', 'lago', 'lana',
  'libro', 'lluvia', 'luna', 'madera', 'mate', 'menta', 'monte', 'nieve',
  'norte', 'nube', 'piedra', 'pino', 'playa', 'puente', 'rama', 'roble',
  'rueda', 'sauce', 'sierra', 'silla', 'sol', 'tierra', 'trigo', 'viento',
] as const;

/** Returns an integer from 0 up to, but not including, `length`. */
type PickIndex = (length: number) => number;

function pickWord(pickIndex: PickIndex): string {
  return WORDS[pickIndex(WORDS.length)] ?? WORDS[0];
}

function isForbidden(value: string): boolean {
  const compact = value.replaceAll(/[.-]/g, '');
  return (
    FORBIDDEN_ANYWHERE.some((term) => compact.includes(term)) ||
    value.split(/[.-]/).some((word) => FORBIDDEN_WORDS.has(word))
  );
}

export class Alias {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static parse(text: string): Result<Alias, AliasError> {
    if (!FORMAT.test(text)) {
      return err({ code: 'ALIAS_INVALID' });
    }
    const value = text.toLowerCase();
    return isForbidden(value) ? err({ code: 'ALIAS_NOT_ALLOWED' }) : ok(new Alias(value));
  }

  /** The caller must still check that nobody owns the generated alias. */
  static generate(pickIndex: PickIndex): Alias {
    return new Alias([pickWord(pickIndex), pickWord(pickIndex), pickWord(pickIndex)].join('.'));
  }
}
