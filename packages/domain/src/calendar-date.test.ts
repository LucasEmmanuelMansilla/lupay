import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CalendarDate } from './calendar-date.ts';
import { unwrap } from './test-support.ts';

describe('CalendarDate', () => {
  it('changes day at midnight in Buenos Aires, not in UTC', () => {
    expect(CalendarDate.inArgentina(Date.parse('2026-12-31T02:59:59.999Z')).value).toBe(
      '2026-12-30',
    );
    expect(CalendarDate.inArgentina(Date.parse('2027-01-01T02:59:59.999Z')).year).toBe('2026');
    expect(CalendarDate.inArgentina(Date.parse('2027-01-01T03:00:00Z')).year).toBe('2027');
  });

  it('always produces a real date and preserves chronological order', async () => {
    const instant = fc.integer({ min: 0, max: Date.parse('2100-01-01T00:00:00Z') });
    await fc.assert(
      fc.property(instant, instant, (a, b) => {
        const [first, last] = [
          CalendarDate.inArgentina(Math.min(a, b)),
          CalendarDate.inArgentina(Math.max(a, b)),
        ];
        expect(unwrap(CalendarDate.parse(first.value)).equals(first)).toBe(true);
        expect(first.isAfter(last)).toBe(false);
      }),
    );
  });

  it.each(['2028-02-29', '2000-02-29', '2026-04-30', '2026-12-31'])('accepts %s', (text) => {
    expect(CalendarDate.parse(text).ok).toBe(true);
  });

  it.each(['2026-02-29', '2100-02-29', '2026-04-31', '2026-13-01', '2026-00-10', '2026-1-1', ''])(
    'rejects %j',
    (text) => {
      expect(CalendarDate.parse(text)).toEqual({ ok: false, error: { code: 'INVALID_DATE' } });
    },
  );
});
