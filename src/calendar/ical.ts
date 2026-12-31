// Reads an iCal feed into calendar entries: recurrences expanded, moved and
// cancelled occurrences applied, "free" entries marked as not busy.

import ICAL from "ical.js";
import { COURT } from "../court/config.ts";
import { zoned } from "../court/time.ts";

export interface CalendarEntry {
  uid: string;
  raw: string; // title, cut at 120 chars
  start: number;
  end: number;
  allDay: boolean;
  busy: boolean;
  status: "confirmed" | "tentative" | "cancelled";
}

const MAX_OCCURRENCES = 5000;

function epochOf(t: ICAL.Time): number {
  if (t.isDate) return zoned(`${t.year}-${pad(t.month)}-${pad(t.day)}`, 0, COURT.timeZone);
  if (!t.zone || t.zone.tzid === "floating") {
    return zoned(`${t.year}-${pad(t.month)}-${pad(t.day)}`, t.hour * 60 + t.minute, COURT.timeZone) + t.second * 1000;
  }
  return t.toJSDate().getTime();
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function statusOf(c: ICAL.Component): CalendarEntry["status"] {
  const s = String(c.getFirstPropertyValue("status") ?? "CONFIRMED").toUpperCase();
  return s === "CANCELLED" ? "cancelled" : s === "TENTATIVE" ? "tentative" : "confirmed";
}

function busyOf(c: ICAL.Component): boolean {
  return String(c.getFirstPropertyValue("transp") ?? "OPAQUE").toUpperCase() !== "TRANSPARENT";
}

function entry(c: ICAL.Component, start: ICAL.Time, end: ICAL.Time): CalendarEntry {
  const summary = String(c.getFirstPropertyValue("summary") ?? "");
  return {
    uid: String(c.getFirstPropertyValue("uid") ?? ""),
    raw: summary.slice(0, 120),
    start: epochOf(start),
    end: epochOf(end),
    allDay: start.isDate,
    busy: busyOf(c),
    status: statusOf(c),
  };
}

/** Entries overlapping [from, to). Throws on text that isn't iCal. */
export function readIcs(text: string, from: number, to: number): CalendarEntry[] {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const tz of root.getAllSubcomponents("vtimezone")) ICAL.TimezoneService.register(tz);

  const vevents = root.getAllSubcomponents("vevent");
  const masters = new Map<string, ICAL.Event>();
  const orphans: ICAL.Component[] = [];
  // An event without a UID gets its own key, so two of them don't overwrite each other.
  vevents.forEach((v, i) => {
    if (!v.hasProperty("recurrence-id")) masters.set(String(v.getFirstPropertyValue("uid") ?? `no-uid-${i}`), new ICAL.Event(v));
  });
  for (const v of vevents) {
    if (!v.hasProperty("recurrence-id")) continue;
    const m = masters.get(String(v.getFirstPropertyValue("uid")));
    if (m) m.relateException(v);
    else orphans.push(v);
  }

  const out: CalendarEntry[] = [];
  const keep = (e: CalendarEntry) => {
    if (e.end > from && e.start < to) out.push(e);
  };

  for (const ev of masters.values()) {
    if (!ev.isRecurring()) {
      keep(entry(ev.component, ev.startDate, ev.endDate));
      continue;
    }
    const it = ev.iterator();
    let i = 0;
    for (let next = it.next(); next; next = it.next()) {
      // Stopping early would leave busy time looking free: a calendar we can't expand is unreadable.
      if (++i > MAX_OCCURRENCES) throw new Error(`a recurring event has more than ${MAX_OCCURRENCES} occurrences before the trial window`);
      const d = ev.getOccurrenceDetails(next);
      const e = entry(d.item.component, d.startDate, d.endDate);
      if (epochOf(next) >= to && e.start >= to) break;
      keep(e);
    }
  }
  for (const v of orphans) {
    const ev = new ICAL.Event(v);
    keep(entry(v, ev.startDate, ev.endDate));
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}
