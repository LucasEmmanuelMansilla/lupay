import { expect, it } from 'vitest';
import { parseArgentineTime, toArgentineTime } from './argentine-time.ts';

it('reads the time as a clock in Argentina', () => {
  const instant = Date.parse('2027-01-05T15:00:00.000Z');
  expect(toArgentineTime(instant)).toBe('2027-01-05 12:00');
  expect(parseArgentineTime('2027-01-05 12:00')).toBe(instant);
});

it.each(['2027-02-30 12:00', '2027-01-05 25:00', '2027-01-05', 'mañana', ''])(
  'rejects %j',
  (text) => {
    expect(parseArgentineTime(text)).toBeNull();
  },
);
