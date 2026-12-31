// Brief §12-1 test 23 (fixed iCal inputs) and the Work recurrence check from §9.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readIcs } from "../src/calendar/ical.ts";
import { freeSlots } from "../src/court/slots.ts";
import { COURT } from "../src/court/config.ts";
import { localDate, localHHMM, zoned } from "../src/court/time.ts";
import type { CalendarExhibit } from "../src/court/types.ts";

const tz = COURT.timeZone;
const TRIAL = "2026-12-29";
const FROM = zoned("2026-12-15", 0, tz);
const TO = zoned("2027-01-06", 0, tz);

const VTZ = `BEGIN:VTIMEZONE
TZID:Asia/Seoul
BEGIN:STANDARD
TZOFFSETFROM:+0900
TZOFFSETTO:+0900
TZNAME:KST
DTSTART:19700101T000000
END:STANDARD
END:VTIMEZONE`;

function cal(...events: string[]): string {
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//you-v-you//test//EN", VTZ, ...events, "END:VCALENDAR"].join("\r\n");
}

function vevent(lines: Record<string, string>): string {
  return ["BEGIN:VEVENT", ...Object.entries(lines).map(([k, v]) => `${k}:${v}`), "END:VEVENT"].join("\r\n");
}

function slotsFor(ics: string): string[] {
  const ex: CalendarExhibit[] = readIcs(ics, FROM, TO).map((e, i) => ({ ...e, id: `E${i + 1}`, kind: "calendar" }));
  return freeSlots(TRIAL, ex).map((s) => `${localHHMM(s.start, tz)}~${localHHMM(s.end, tz)}`);
}

const weeklyNoon = {
  UID: "noon@test",
  DTSTAMP: "20261201T000000Z",
  "DTSTART;TZID=Asia/Seoul": "20261222T120000",
  "DTEND;TZID=Asia/Seoul": "20261222T130000",
  RRULE: "FREQ=WEEKLY;BYDAY=TU",
  SUMMARY: "Weekly",
};

test("23a: a weekly event moved on the trial day", () => {
  const moved = vevent({
    UID: "noon@test",
    DTSTAMP: "20261201T000000Z",
    "RECURRENCE-ID;TZID=Asia/Seoul": "20261229T120000",
    "DTSTART;TZID=Asia/Seoul": "20261229T150000",
    "DTEND;TZID=Asia/Seoul": "20261229T160000",
    SUMMARY: "Weekly (moved)",
  });
  assert.deepEqual(slotsFor(cal(vevent(weeklyNoon), moved)), ["07:00~14:45", "16:15~22:30"]);
});

test("23b: the same weekly event cancelled on the trial day", () => {
  const cancelled = vevent({
    UID: "noon@test",
    DTSTAMP: "20261201T000000Z",
    "RECURRENCE-ID;TZID=Asia/Seoul": "20261229T120000",
    "DTSTART;TZID=Asia/Seoul": "20261229T120000",
    "DTEND;TZID=Asia/Seoul": "20261229T130000",
    STATUS: "CANCELLED",
    SUMMARY: "Weekly",
  });
  assert.deepEqual(slotsFor(cal(vevent(weeklyNoon), cancelled)), ["07:00~22:30"]);
});

test("23b': cancelled with EXDATE instead", () => {
  const ex = vevent({ ...weeklyNoon, "EXDATE;TZID=Asia/Seoul": "20261229T120000" });
  assert.deepEqual(slotsFor(cal(ex)), ["07:00~22:30"]);
});

test("23c: a UTC event", () => {
  const e = vevent({ UID: "utc@test", DTSTAMP: "20261201T000000Z", DTSTART: "20261229T030000Z", DTEND: "20261229T040000Z", SUMMARY: "UTC" });
  assert.deepEqual(slotsFor(cal(e)), ["07:00~11:45", "13:15~22:30"]);
});

test("23d: an event from the night before", () => {
  const e = vevent({ UID: "n@test", DTSTAMP: "20261201T000000Z", "DTSTART;TZID=Asia/Seoul": "20261228T230000", "DTEND;TZID=Asia/Seoul": "20261229T080000", SUMMARY: "Night" });
  assert.deepEqual(slotsFor(cal(e)), ["08:15~22:30"]);
});

test("23e: an event running past midnight", () => {
  const e = vevent({ UID: "m@test", DTSTAMP: "20261201T000000Z", "DTSTART;TZID=Asia/Seoul": "20261229T210000", "DTEND;TZID=Asia/Seoul": "20261230T010000", SUMMARY: "Late" });
  assert.deepEqual(slotsFor(cal(e)), ["07:00~20:45"]);
});

test("23f: a 'free' event does not block", () => {
  const e = vevent({ UID: "f@test", DTSTAMP: "20261201T000000Z", "DTSTART;TZID=Asia/Seoul": "20261229T120000", "DTEND;TZID=Asia/Seoul": "20261229T130000", TRANSP: "TRANSPARENT", SUMMARY: "Free" });
  assert.deepEqual(slotsFor(cal(e)), ["07:00~22:30"]);
});

test("23g: overlapping events merge", () => {
  const a = vevent({ UID: "o1@test", DTSTAMP: "20261201T000000Z", "DTSTART;TZID=Asia/Seoul": "20261229T120000", "DTEND;TZID=Asia/Seoul": "20261229T130000", SUMMARY: "One" });
  const b = vevent({ UID: "o2@test", DTSTAMP: "20261201T000000Z", "DTSTART;TZID=Asia/Seoul": "20261229T123000", "DTEND;TZID=Asia/Seoul": "20261229T140000", SUMMARY: "Two" });
  assert.deepEqual(slotsFor(cal(a, b)), ["07:00~11:45", "14:15~22:30"]);
});

test("§9: Work recurring Mon-Wed from 12-29 to 01-05 expands to four days; the trip spans days", () => {
  const work = vevent({
    UID: "work@test",
    DTSTAMP: "20261201T000000Z",
    "DTSTART;TZID=Asia/Seoul": "20261229T083000",
    "DTEND;TZID=Asia/Seoul": "20261229T180000",
    RRULE: "FREQ=WEEKLY;BYDAY=MO,TU,WE;UNTIL=20270105T235959Z",
    SUMMARY: "Work",
  });
  const trip = vevent({ UID: "trip@test", DTSTAMP: "20261201T000000Z", "DTSTART;TZID=Asia/Seoul": "20261231T080000", "DTEND;TZID=Asia/Seoul": "20270102T210000", SUMMARY: "Family trip" });
  const due = vevent({ UID: "due@test", DTSTAMP: "20261201T000000Z", "DTSTART;VALUE=DATE": "20270102", "DTEND;VALUE=DATE": "20270103", SUMMARY: "Blog post due" });
  const got = readIcs(cal(work, trip, due), FROM, TO);
  const works = got.filter((e) => e.raw === "Work").map((e) => `${localDate(e.start, tz)} ${localHHMM(e.start, tz)}~${localHHMM(e.end, tz)}`);
  assert.deepEqual(works, ["2026-12-29 08:30~18:00", "2026-12-30 08:30~18:00", "2027-01-04 08:30~18:00", "2027-01-05 08:30~18:00"]);
  const t = got.find((e) => e.raw === "Family trip")!;
  assert.equal(`${localDate(t.start, tz)} ${localHHMM(t.start, tz)}`, "2026-12-31 08:00");
  assert.equal(`${localDate(t.end, tz)} ${localHHMM(t.end, tz)}`, "2027-01-02 21:00");
  const d = got.find((e) => e.raw === "Blog post due")!;
  assert.equal(d.allDay, true);
  assert.equal(localDate(d.start, tz), "2027-01-02");
});

test("not iCal: throws", () => {
  assert.throws(() => readIcs("<html>nope</html>", FROM, TO));
});

test("two events without a UID are both kept", () => {
  const a = vevent({ DTSTAMP: "20261201T000000Z", "DTSTART;TZID=Asia/Seoul": "20261229T120000", "DTEND;TZID=Asia/Seoul": "20261229T130000", SUMMARY: "One" });
  const b = vevent({ DTSTAMP: "20261201T000000Z", "DTSTART;TZID=Asia/Seoul": "20261229T150000", "DTEND;TZID=Asia/Seoul": "20261229T160000", SUMMARY: "Two" });
  assert.deepEqual(readIcs(cal(a, b), FROM, TO).map((e) => e.raw).sort(), ["One", "Two"]);
});

test("a daily event that started too long ago to expand makes the calendar unreadable instead of looking free", () => {
  const old = vevent({ UID: "old@test", DTSTAMP: "20261201T000000Z", "DTSTART;TZID=Asia/Seoul": "20000101T090000", "DTEND;TZID=Asia/Seoul": "20000101T180000", RRULE: "FREQ=DAILY", SUMMARY: "Old" });
  assert.throws(() => readIcs(cal(old), FROM, TO), /more than 5000 occurrences/);
});
