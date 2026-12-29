import type { DomainError } from './errors.ts';
import { err, ok, type Result } from './result.ts';

/** Milliseconds since the Unix epoch. The domain never reads the clock: it receives instants. */
export type Instant = number;

const ISO_DATE = /^[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])$/;
const MONTHS_WITH_30_DAYS = new Set([4, 6, 9, 11]);

// en-CA writes year, month and day in ISO order.
const ARGENTINE_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Argentina/Buenos_Aires',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return isLeap ? 29 : 28;
  }
  return MONTHS_WITH_30_DAYS.has(month) ? 30 : 31;
}

/** A day in the Argentine calendar, without time. */
export class CalendarDate {
  /** ISO format, so that text order is also chronological order. */
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static parse(text: string): Result<CalendarDate, DomainError> {
    const isRealDay =
      ISO_DATE.test(text) &&
      Number(text.slice(8)) <= daysInMonth(Number(text.slice(0, 4)), Number(text.slice(5, 7)));
    return isRealDay ? ok(new CalendarDate(text)) : err({ code: 'INVALID_DATE' });
  }

  static inArgentina(instant: Instant): CalendarDate {
    return new CalendarDate(ARGENTINE_DATE.format(instant));
  }

  get year(): string {
    return this.value.slice(0, 4);
  }

  equals(other: CalendarDate): boolean {
    return this.value === other.value;
  }

  isAfter(other: CalendarDate): boolean {
    return this.value > other.value;
  }
}
