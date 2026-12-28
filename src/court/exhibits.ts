// Turns calendar entries and the owner's statements into numbered exhibits
// (brief §6-2). Only this code makes exhibits.

import type { CalendarEntry } from "../calendar/ical.ts";
import { COURT } from "./config.ts";
import { addDays, localDate, zoned } from "./time.ts";
import type { CalendarExhibit, Exhibit, Road } from "./types.ts";

const tz = COURT.timeZone;

/** Trial day, 7 days after, 14 days before. */
export function window(trialDate: string): { from: number; to: number } {
  return {
    from: zoned(addDays(trialDate, -COURT.pastLookbackDays), 0, tz),
    to: zoned(addDays(trialDate, COURT.lookaheadDays + 1), 0, tz),
  };
}

/**
 * Numbering: entries from the trial day on (by time), then the owner's
 * statement, then earlier entries (by time).
 */
export function buildExhibits(trialDate: string, entries: CalendarEntry[], statement: string): Exhibit[] {
  const { from, to } = window(trialDate);
  const inRange = entries.filter((e) => e.end > from && e.start < to).sort((a, b) => a.start - b.start || a.end - b.end);
  const trialStart = zoned(trialDate, 0, tz);
  const later = inRange.filter((e) => e.end > trialStart);
  const earlier = inRange.filter((e) => e.end <= trialStart);
  const out: Exhibit[] = [];
  const cal = (e: CalendarEntry): CalendarExhibit => ({
    id: `E${out.length + 1}`,
    kind: "calendar",
    raw: e.raw.slice(0, 120),
    start: e.start,
    end: e.end,
    allDay: e.allDay,
    busy: e.busy,
    status: e.status,
  });
  for (const e of later) out.push(cal(e));
  out.push({ id: `E${out.length + 1}`, kind: "statement", raw: statement });
  for (const e of earlier) out.push(cal(e));
  return out;
}

export function statementFor(a: Road, b: Road): string {
  return `${a.name} postponed ${a.postponed} time(s); ${b.name} postponed ${b.postponed} time(s).`;
}

/** Find the exhibit for a past/deadline event the owner picks by title and date. */
export function pick(exhibits: Exhibit[], raw: string, date: string): CalendarExhibit {
  const e = exhibits.find(
    (x): x is CalendarExhibit => x.kind === "calendar" && x.raw === raw && localDate(x.start, tz) === date,
  );
  if (!e) throw new Error(`no exhibit "${raw}" on ${date}`);
  return e;
}
