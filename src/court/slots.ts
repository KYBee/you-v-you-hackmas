// Free time on a day (brief §7-1). Uses only times and status, never titles.

import { COURT } from "./config.ts";
import { zoned, minutes, lengthMinutes, localDate } from "./time.ts";
import type { CalendarExhibit, Exhibit, Road, Slot } from "./types.ts";

const tz = COURT.timeZone;

export function calendarOnly(exhibits: Exhibit[]): CalendarExhibit[] {
  return exhibits.filter((e): e is CalendarExhibit => e.kind === "calendar");
}

/** Does this entry take time away? All-day, free and cancelled entries do not. */
export function blocks(e: CalendarExhibit): boolean {
  return !e.allDay && e.busy && e.status !== "cancelled";
}

export function freeSlots(date: string, exhibits: Exhibit[]): Slot[] {
  const dayStart = zoned(date, COURT.dayStart, tz);
  const dayEnd = zoned(date, COURT.dayEnd, tz);
  const pad = minutes(COURT.bufferMinutes);

  const busy = calendarOnly(exhibits)
    .filter(blocks)
    .map((e) => ({ start: e.start - pad, end: e.end + pad }))
    .filter((b) => b.end > dayStart && b.start < dayEnd)
    .sort((a, b) => a.start - b.start);

  const merged: Slot[] = [];
  for (const b of busy) {
    const last = merged.at(-1);
    if (last && b.start <= last.end) last.end = Math.max(last.end, b.end);
    else merged.push({ ...b });
  }

  const free: Slot[] = [];
  let cursor = dayStart;
  for (const b of merged) {
    if (b.start > cursor) free.push({ start: cursor, end: Math.min(b.start, dayEnd) });
    cursor = Math.max(cursor, b.end);
    if (cursor >= dayEnd) break;
  }
  if (cursor < dayEnd) free.push({ start: cursor, end: dayEnd });
  return free.filter((s) => s.end > s.start);
}

/**
 * Slots cut at the road's deadline, only on the deadline day itself (§7-1:
 * "재판날이 마감이면 마감 전에 끝나야 한다"). A deadline that has already passed
 * does not block the day: a late task can still be done (and scores 25 for waiting).
 */
export function usableSlots(date: string, exhibits: Exhibit[], deadline: number | null): Slot[] {
  const cap = deadline !== null && localDate(deadline, COURT.timeZone) === date ? deadline : null;
  return freeSlots(date, exhibits)
    .map((s) => ({ start: s.start, end: cap === null ? s.end : Math.min(s.end, cap) }))
    .filter((s) => s.end > s.start);
}

/** Earliest placement of a task lasting `mins` on `date`, or null. */
export function earliestFit(
  date: string,
  exhibits: Exhibit[],
  mins: number,
  deadline: number | null,
): Slot | null {
  for (const s of usableSlots(date, exhibits, deadline)) {
    if (lengthMinutes(s.start, s.end) >= mins) return { start: s.start, end: s.start + minutes(mins) };
  }
  return null;
}

/** Earliest placement that also avoids an already-taken slot. */
export function earliestFitAvoiding(
  date: string,
  exhibits: Exhibit[],
  mins: number,
  deadline: number | null,
  taken: Slot,
): Slot | null {
  for (const s of usableSlots(date, exhibits, deadline).flatMap((f) => subtract(f, taken))) {
    if (lengthMinutes(s.start, s.end) >= mins) return { start: s.start, end: s.start + minutes(mins) };
  }
  return null;
}

export function fitRoad(date: string, exhibits: Exhibit[], road: Road): Slot | null {
  return earliestFit(date, exhibits, road.minutes, road.deadline);
}

export function longestUsable(date: string, exhibits: Exhibit[], deadline: number | null): number {
  return Math.max(0, ...usableSlots(date, exhibits, deadline).map((s) => lengthMinutes(s.start, s.end)));
}

/**
 * Can both roads be placed on the same day without overlapping?
 * Tries each order, putting the first task at the start of each usable slot
 * and then looking for room for the second in what is left.
 */
export function bothFit(date: string, exhibits: Exhibit[], a: Road, b: Road): [Slot, Slot] | null {
  for (const [first, second] of [
    [a, b],
    [b, a],
  ] as const) {
    for (const s of usableSlots(date, exhibits, first.deadline)) {
      if (lengthMinutes(s.start, s.end) < first.minutes) continue;
      const placed: Slot = { start: s.start, end: s.start + minutes(first.minutes) };
      const left = usableSlots(date, exhibits, second.deadline).flatMap((f) => subtract(f, placed));
      const spot = left.find((f) => lengthMinutes(f.start, f.end) >= second.minutes);
      if (spot) {
        const other: Slot = { start: spot.start, end: spot.start + minutes(second.minutes) };
        return first === a ? [placed, other] : [other, placed];
      }
    }
  }
  return null;
}

function subtract(free: Slot, taken: Slot): Slot[] {
  if (taken.end <= free.start || taken.start >= free.end) return [free];
  const out: Slot[] = [];
  if (taken.start > free.start) out.push({ start: free.start, end: taken.start });
  if (taken.end < free.end) out.push({ start: taken.end, end: free.end });
  return out;
}
