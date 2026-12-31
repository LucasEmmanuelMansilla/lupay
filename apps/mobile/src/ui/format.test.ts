import type { Money } from '@lupay/contracts';
import {
  formatCountdown,
  formatDue,
  formatMoment,
  formatMoney,
  formatPeriod,
  formatSignedMoney,
  speakCountdown,
  speakMoney,
} from './format';

const ars = (amountMinor: string): Money => ({ amountMinor, currency: 'ARS' });
const NOW = Date.parse('2026-12-29T21:40:00.000Z');

test.each([
  ['0', '$ 0', '$ 0', '0 pesos'],
  ['5', '$ 0,05', '+ $ 0,05', '0 pesos con 5 centavos'],
  ['101', '$ 1,01', '+ $ 1,01', '1 peso con 1 centavo'],
  ['123456789', '$ 1.234.567,89', '+ $ 1.234.567,89', '1234567 pesos con 89 centavos'],
  ['-120000', '$ 1.200', '− $ 1.200', '1200 pesos'],
  // One more than the largest whole number a floating point value can hold.
  [
    '9007199254740993',
    '$ 90.071.992.547.409,93',
    '+ $ 90.071.992.547.409,93',
    '90071992547409 pesos con 93 centavos',
  ],
])('writes and says %s', (minor, written, signed, spoken) => {
  expect(formatMoney(ars(minor))).toBe(written);
  expect(formatSignedMoney(ars(minor))).toBe(signed);
  expect(speakMoney(ars(minor))).toBe(spoken);
});

test.each([
  ['2026-12-29T03:00:00.000Z', 'hoy, 00:00'],
  // Already the 29th in Greenwich, still the 28th in Argentina.
  ['2026-12-29T02:59:00.000Z', 'ayer, 23:59'],
  ['2026-12-27T19:00:00.000Z', 'domingo, 16:00'],
  ['2026-12-04T12:00:00.000Z', '4 de diciembre, 09:00'],
  ['2025-12-04T12:00:00.000Z', '4 de diciembre de 2025, 09:00'],
  ['2027-01-05T15:00:00.000Z', '5 de enero, 12:00'],
])('says when %s was', (instant, expected) => {
  expect(formatMoment(instant, NOW)).toBe(expected);
});

test.each([
  ['2026-12-28', 'Venció ayer'],
  ['2026-12-29', 'Vence hoy'],
  ['2026-12-30', 'Vence mañana'],
  ['2026-12-25', 'Venció el viernes'],
  ['2027-01-01', 'Vence el viernes'],
  ['2027-01-10', 'Vence el 10 de enero'],
])('says when a bill of %s is due', (date, expected) => {
  expect(formatDue(date, NOW)).toBe(expected);
});

test('says periods and countdowns', () => {
  expect(formatPeriod('2026-12')).toBe('diciembre');
  expect(formatCountdown(300_000)).toBe('5 min 0 s');
  expect(formatCountdown(59_001)).toBe('1 min 0 s');
  expect(formatCountdown(-5)).toBe('0 s');
  expect(speakCountdown(272_000)).toBe('4 minutos y 32 segundos');
  expect(speakCountdown(61_000)).toBe('1 minuto y 1 segundo');
  expect(speakCountdown(120_000)).toBe('2 minutos');
  expect(speakCountdown(0)).toBe('0 segundos');
});
