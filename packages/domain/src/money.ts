import { err, ok, type Result } from './result.ts';

type InvalidAmount = { readonly code: 'INVALID_AMOUNT' };

const DECIMAL = /^[0-9]{1,16}(?:\.[0-9]{1,2})?$/;
const MINOR_UNITS = /^(?:0|-?[1-9][0-9]{0,18})$/;

/** An exact amount of Argentine pesos, in cents. Negative amounts exist only as ledger entries. */
export class Money {
  static readonly zero = new Money(0n);

  readonly minor: bigint;

  private constructor(minor: bigint) {
    this.minor = minor;
  }

  static ofMinor(minor: bigint): Money {
    return new Money(minor);
  }

  /** Reads a non-negative decimal such as "50000.00", the format used by the agent's tools. */
  static parseDecimal(text: string): Result<Money, InvalidAmount> {
    if (!DECIMAL.test(text)) {
      return err({ code: 'INVALID_AMOUNT' });
    }
    const [units = '', cents = ''] = text.split('.');
    return ok(new Money(BigInt(units + cents.padEnd(2, '0'))));
  }

  static fromJSON(value: unknown): Result<Money, InvalidAmount> {
    if (
      typeof value === 'object' &&
      value !== null &&
      'amountMinor' in value &&
      'currency' in value &&
      value.currency === 'ARS' &&
      typeof value.amountMinor === 'string' &&
      MINOR_UNITS.test(value.amountMinor)
    ) {
      return ok(new Money(BigInt(value.amountMinor)));
    }
    return err({ code: 'INVALID_AMOUNT' });
  }

  toJSON(): { readonly amountMinor: string; readonly currency: 'ARS' } {
    return { amountMinor: this.minor.toString(), currency: 'ARS' };
  }

  /** Exact text such as "-1234.50", the format the agent's model reads. */
  toDecimal(): string {
    const digits = this.minor.toString().replace('-', '').padStart(3, '0');
    return `${this.isNegative() ? '-' : ''}${digits.slice(0, -2)}.${digits.slice(-2)}`;
  }

  plus(other: Money): Money {
    return new Money(this.minor + other.minor);
  }

  minus(other: Money): Money {
    return new Money(this.minor - other.minor);
  }

  negated(): Money {
    return new Money(-this.minor);
  }

  equals(other: Money): boolean {
    return this.minor === other.minor;
  }

  isGreaterThan(other: Money): boolean {
    return this.minor > other.minor;
  }

  isPositive(): boolean {
    return this.minor > 0n;
  }

  isNegative(): boolean {
    return this.minor < 0n;
  }
}
