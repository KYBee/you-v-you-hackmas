// Wall-clock helpers. Dates are "YYYY-MM-DD" strings in the court's time zone;
// instants are epoch milliseconds.

const MINUTE = 60_000;
const DAY = 86_400_000;

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

function wallParts(epoch: number, timeZone: string) {
  const parts: Record<string, string> = {};
  for (const p of formatter(timeZone).formatToParts(new Date(epoch))) parts[p.type] = p.value;
  return {
    y: Number(parts.year),
    m: Number(parts.month),
    d: Number(parts.day),
    h: Number(parts.hour),
    min: Number(parts.minute),
    s: Number(parts.second),
  };
}

function offsetAt(epoch: number, timeZone: string): number {
  const w = wallParts(epoch, timeZone);
  return Date.UTC(w.y, w.m - 1, w.d, w.h, w.min, w.s) - (epoch - (epoch % 1000));
}

/** Epoch for a wall-clock minute-of-day on a date in a zone. */
export function zoned(date: string, minuteOfDay: number, timeZone: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, 0, minuteOfDay);
  let epoch = guess - offsetAt(guess, timeZone);
  const again = guess - offsetAt(epoch, timeZone);
  if (again !== epoch) epoch = again;
  return epoch;
}

export function localDate(epoch: number, timeZone: string): string {
  const w = wallParts(epoch, timeZone);
  return `${w.y}-${String(w.m).padStart(2, "0")}-${String(w.d).padStart(2, "0")}`;
}

export function localHHMM(epoch: number, timeZone: string): string {
  const w = wallParts(epoch, timeZone);
  return `${String(w.h).padStart(2, "0")}:${String(w.min).padStart(2, "0")}`;
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * DAY).toISOString().slice(0, 10);
}

/** Whole calendar days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / DAY);
}

export function minutes(n: number): number {
  return n * MINUTE;
}

export function lengthMinutes(start: number, end: number): number {
  // Whole minutes only: 59 min 31 s of room does not hold a 60-minute task.
  return Math.floor((end - start) / MINUTE);
}
