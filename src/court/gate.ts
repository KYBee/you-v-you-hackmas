// What to do with the night's calendar read (brief §10, test 21).

import type { CalendarEntry } from "../calendar/ical.ts";

export type CalendarRead = { ok: true; entries: CalendarEntry[] } | { ok: false; error: string };

export type GateResult =
  | { proceed: true; notice: "none" | "empty-calendar" }
  | { proceed: false; notice: "calendar-unreadable" };

export function calendarGate(read: CalendarRead): GateResult {
  if (!read.ok) return { proceed: false, notice: "calendar-unreadable" };
  return { proceed: true, notice: read.entries.length === 0 ? "empty-calendar" : "none" };
}
