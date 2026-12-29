import { err, ok, type Result } from './result.ts';

type InvalidIdentifier = { readonly code: 'INVALID_IDENTIFIER' };

const INVALID: Result<never, InvalidIdentifier> = err({ code: 'INVALID_IDENTIFIER' });

// Shape and weights: BCRA, "Sistema Nacional de Pagos - Servicios de pago", sections 1 to 3.
const IDENTIFIER = /^[0-9]{22}$/;
const FIRST_BLOCK_WEIGHTS = [7, 1, 3, 9, 7, 1, 3];
const SECOND_BLOCK_WEIGHTS = [3, 9, 7, 1, 3, 9, 7, 1, 3, 9, 7, 1, 3];
const CVU_ENTITY = '000';
const CVU_SECOND_BLOCK_PREFIX = '0';

function checkDigit(digits: string, weights: readonly number[]): string {
  const sum = weights.reduce((total, weight, i) => total + weight * Number(digits.charAt(i)), 0);
  return ((10 - (sum % 10)) % 10).toString();
}

function withCheckDigits(first: string, second: string): string {
  return (
    first +
    checkDigit(first, FIRST_BLOCK_WEIGHTS) +
    second +
    checkDigit(second, SECOND_BLOCK_WEIGHTS)
  );
}

function hasValidCheckDigits(value: string): boolean {
  return IDENTIFIER.test(value) && withCheckDigits(value.slice(0, 7), value.slice(8, 21)) === value;
}

function mask(value: string): string {
  return `•••• ${value.slice(-4)}`;
}

export class Cvu {
  readonly kind = 'cvu';
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static parse(value: string): Result<Cvu, InvalidIdentifier> {
    return hasValidCheckDigits(value) &&
      value.startsWith(CVU_ENTITY) &&
      value.startsWith(CVU_SECOND_BLOCK_PREFIX, 8)
      ? ok(new Cvu(value))
      : INVALID;
  }

  static create(parts: {
    readonly pspCode: string;
    readonly customer: string;
  }): Result<Cvu, InvalidIdentifier> {
    return Cvu.parse(
      withCheckDigits(CVU_ENTITY + parts.pspCode, CVU_SECOND_BLOCK_PREFIX + parts.customer),
    );
  }

  masked(): string {
    return mask(this.value);
  }
}

export class Cbu {
  readonly kind = 'cbu';
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static parse(value: string): Result<Cbu, InvalidIdentifier> {
    return hasValidCheckDigits(value) && !value.startsWith(CVU_ENTITY)
      ? ok(new Cbu(value))
      : INVALID;
  }

  static create(parts: {
    readonly entity: string;
    readonly branch: string;
    readonly account: string;
  }): Result<Cbu, InvalidIdentifier> {
    return Cbu.parse(withCheckDigits(parts.entity + parts.branch, parts.account));
  }

  masked(): string {
    return mask(this.value);
  }
}

export type AccountIdentifier = Cvu | Cbu;

export function parseAccountIdentifier(
  value: string,
): Result<AccountIdentifier, InvalidIdentifier> {
  return value.startsWith(CVU_ENTITY) ? Cvu.parse(value) : Cbu.parse(value);
}
