const OFFSET_MS = -3 * 60 * 60 * 1000;
const FORMAT = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/;

/** "2026-12-28 18:40", as a clock in Argentina shows it. */
export const toArgentineTime = (instant: number) =>
  new Date(instant + OFFSET_MS).toISOString().slice(0, 16).replace('T', ' ');

/** The same text back to an instant. Null when that date or time does not exist. */
export function parseArgentineTime(text: string): number | null {
  const [, date, time] = FORMAT.exec(text) ?? [];
  const instant = Date.parse(`${String(date)}T${String(time)}:00.000-03:00`);
  // February 30 would otherwise become a day in March.
  return Number.isFinite(instant) && toArgentineTime(instant) === text ? instant : null;
}
