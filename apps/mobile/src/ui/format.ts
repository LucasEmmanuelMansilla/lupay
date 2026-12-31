import type { Money } from '@lupay/contracts';

const DAY_MS = 24 * 60 * 60 * 1000;
const HALF_YEAR_MS = 182 * DAY_MS;
// Argentina has had a fixed offset, without daylight saving, since 2009.
const ARGENTINA_OFFSET_MS = -3 * 60 * 60 * 1000;
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

export const HIDDEN_AMOUNT = '$ ••••';

/** Works on the text: an amount never becomes a floating point number (INV-1). */
export function splitMoney({ amountMinor }: Money) {
  const isNegative = amountMinor.startsWith('-');
  const digits = amountMinor.replace('-', '').padStart(3, '0');
  return {
    isNegative,
    isZero: /^0+$/.test(digits),
    whole: digits.slice(0, -2).replace(/\B(?=(?:\d{3})+$)/g, '.'),
    cents: digits.slice(-2),
  };
}

/** Without sign. The cents show only when there are any. */
export function formatMoney(money: Money): string {
  const { whole, cents } = splitMoney(money);
  return cents === '00' ? `$ ${whole}` : `$ ${whole},${cents}`;
}

export function formatSignedMoney(money: Money): string {
  const { isNegative, isZero } = splitMoney(money);
  return isZero ? formatMoney(money) : `${isNegative ? '−' : '+'} ${formatMoney(money)}`;
}

/** What a screen reader says: whole numbers without separators are read as an amount. */
export function speakMoney(money: Money): string {
  const { whole, cents } = splitMoney(money);
  const pesos = whole.replaceAll('.', '');
  const main = `${pesos} ${pesos === '1' ? 'peso' : 'pesos'}`;
  if (cents === '00') {
    return main;
  }
  return `${main} con ${String(Number(cents))} ${cents === '01' ? 'centavo' : 'centavos'}`;
}

const inArgentina = (instant: number) => new Date(instant + ARGENTINA_OFFSET_MS);
const dayNumber = (instant: number) => Math.floor((instant + ARGENTINA_OFFSET_MS) / DAY_MS);
const nameOf = (names: readonly string[], index: number) => names[index] ?? '';

function describeDate(date: Date, now: number): string {
  const month = nameOf(MONTHS, date.getUTCMonth());
  const year = date.getUTCFullYear();
  // "4 de enero" said in December is clear. Half a year away it no longer is.
  const isNear = Math.abs(date.getTime() - now) < HALF_YEAR_MS;
  return `${String(date.getUTCDate())} de ${month}${isNear ? '' : ` de ${String(year)}`}`;
}

/** "hoy", "ayer", "domingo" or "4 de diciembre". */
export function formatDay(iso: string, now: number): string {
  const instant = Date.parse(iso);
  const daysAgo = dayNumber(now) - dayNumber(instant);
  if (daysAgo === 0) {
    return 'hoy';
  }
  if (daysAgo === 1) {
    return 'ayer';
  }
  const date = inArgentina(instant);
  return daysAgo > 1 && daysAgo < 7 ? nameOf(WEEKDAYS, date.getUTCDay()) : describeDate(date, now);
}

export function formatMoment(iso: string, now: number): string {
  const date = inArgentina(Date.parse(iso));
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${formatDay(iso, now)}, ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

/** For a calendar date without time: "Vence mañana", "Venció el viernes". */
export function formatDue(isoDate: string, now: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  const daysLeft = Math.floor(date.getTime() / DAY_MS) - dayNumber(now);
  const near = new Map([
    [-1, 'Venció ayer'],
    [0, 'Vence hoy'],
    [1, 'Vence mañana'],
  ]).get(daysLeft);
  if (near) {
    return near;
  }
  const verb = daysLeft < 0 ? 'Venció' : 'Vence';
  const day = Math.abs(daysLeft) < 7 ? nameOf(WEEKDAYS, date.getUTCDay()) : describeDate(date, now);
  return `${verb} el ${day}`;
}

/** From "2026-12" to "diciembre". */
export const formatPeriod = (period: string) => nameOf(MONTHS, Number(period.slice(5)) - 1);

function splitCountdown(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return { minutes: Math.floor(total / 60), seconds: total % 60 };
}

export function formatCountdown(ms: number): string {
  const { minutes, seconds } = splitCountdown(ms);
  const rest = `${String(seconds)} s`;
  return minutes > 0 ? `${String(minutes)} min ${rest}` : rest;
}

const count = (value: number, unit: string) => `${String(value)} ${unit}${value === 1 ? '' : 's'}`;

/** The same, in whole words for a screen reader. */
export function speakCountdown(ms: number): string {
  const { minutes, seconds } = splitCountdown(ms);
  const parts = [
    ...(minutes > 0 ? [count(minutes, 'minuto')] : []),
    ...(seconds > 0 || minutes === 0 ? [count(seconds, 'segundo')] : []),
  ];
  return parts.join(' y ');
}

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
