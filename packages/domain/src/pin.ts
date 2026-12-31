import type { DomainError } from './errors.ts';
import { err, ok, type Result } from './result.ts';

const LENGTH = 6;
const ASCENDING = '0123456789';
const DESCENDING = '9876543210';

/** The secret code of a person. It never goes through the conversation nor reaches a log. */
export class Pin {
  readonly #digits: string;

  private constructor(digits: string) {
    this.#digits = digits;
  }

  /** Rejects the codes that anyone would try first. */
  static parse(text: string): Result<Pin, DomainError> {
    const isWellFormed = new RegExp(`^[0-9]{${String(LENGTH)}}$`).test(text);
    const isTrivial =
      new Set(text).size === 1 || ASCENDING.includes(text) || DESCENDING.includes(text);
    return isWellFormed && !isTrivial ? ok(new Pin(text)) : err({ code: 'PIN_INVALID' });
  }

  /** A method and not a property, so that printing or serializing a PIN never shows it. */
  reveal(): string {
    return this.#digits;
  }
}
