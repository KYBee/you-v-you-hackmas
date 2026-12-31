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
    key: entryKey(e),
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

export function entryKey(e: CalendarEntry): string {
  return `${e.uid}|${localDate(e.start, tz)}`;
}

/**
 * Morning re-check (§10): put the morning calendar on the night's numbers.
 * Same entry → same E number with the morning times; gone → dropped; new → next numbers.
 * Returns the morning exhibits and the numbers that changed or vanished.
 */
export function remapMorning(night: Exhibit[], morning: CalendarEntry[], trialDate: string): { exhibits: Exhibit[]; changed: string[]; added: string[] } {
  const { from, to } = window(trialDate);
  const inRange = morning.filter((e) => e.end > from && e.start < to).sort((a, b) => a.start - b.start || a.end - b.end);
  // Matched entries, not keys: a recurring event can occur twice on one day with the same uid|day key.
  const used = new Set<CalendarEntry>();
  const out: Exhibit[] = [];
  const changed: string[] = [];
  for (const n of night) {
    if (n.kind !== "calendar") {
      out.push(n);
      continue;
    }
    const m = inRange.find((e) => entryKey(e) === n.key && !used.has(e));
    if (!m) {
      changed.push(n.id);
      continue;
    }
    used.add(m);
    const next: CalendarExhibit = { ...n, raw: m.raw.slice(0, 120), start: m.start, end: m.end, allDay: m.allDay, busy: m.busy, status: m.status };
    // A renamed entry counts as changed too: claims may lean on what it was.
    if (next.raw !== n.raw || next.start !== n.start || next.end !== n.end || next.allDay !== n.allDay || next.busy !== n.busy || next.status !== n.status) changed.push(n.id);
    out.push(next);
  }
  let k = night.length;
  const added: string[] = [];
  for (const e of inRange.filter((x) => !used.has(x))) {
    added.push(`E${k + 1}`);
    out.push({ id: `E${++k}`, kind: "calendar", raw: e.raw.slice(0, 120), start: e.start, end: e.end, allDay: e.allDay, busy: e.busy, status: e.status, key: entryKey(e) });
  }
  return { exhibits: out, changed, added };
}
