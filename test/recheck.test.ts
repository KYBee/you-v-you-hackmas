// Morning re-check: the same entries keep their numbers; renamed or moved ones are marked changed.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { CalendarEntry } from "../src/calendar/ical.ts";
import { buildExhibits, remapMorning } from "../src/court/exhibits.ts";
import { at } from "./fixtures/example9.ts";

const ev = (uid: string, raw: string, from: string, to: string): CalendarEntry => ({ uid, raw, start: at("2026-12-29", from), end: at("2026-12-29", to), allDay: false, busy: true, status: "confirmed" });
// A recurring event that happens twice on the trial day shares one uid.
const night = [ev("r1", "Standup", "09:00", "09:15"), ev("r1", "Standup", "18:00", "18:15"), ev("g1", "Gym", "20:00", "21:00")];

test("a recurring event that occurs twice in one day keeps both entries on the re-check", () => {
  const ex = buildExhibits("2026-12-29", night, "");
  const m = remapMorning(ex, [...night].reverse(), "2026-12-29");
  assert.deepEqual(m.changed, []);
  assert.equal(m.exhibits.filter((e) => e.kind === "calendar").length, 3);
});

test("an entry renamed overnight counts as changed", () => {
  const ex = buildExhibits("2026-12-29", night, "");
  const gym = ex.find((e) => e.kind === "calendar" && e.raw === "Gym")!;
  const m = remapMorning(ex, night.map((e) => (e.uid === "g1" ? { ...e, raw: "Dentist" } : e)), "2026-12-29");
  assert.deepEqual(m.changed, [gym.id]);
});

test("a deadline on one occurrence of a recurring event follows that occurrence when it moves to another day", async () => {
  const { refreshDeadline } = await import("../src/night/pipeline.ts");
  const due = (day: string, hhmm: string): CalendarEntry => ({ uid: "d1", raw: "Blog post due", start: at(day, hhmm), end: at(day, hhmm), allDay: false, busy: true, status: "confirmed" });
  const ex = buildExhibits("2026-12-29", [due("2026-12-31", "18:00"), due("2027-01-02", "18:00")], "");
  const pickedId = ex.find((e) => e.kind === "calendar" && e.start === at("2027-01-02", "18:00"))!.id;
  const road = { id: "B" as const, name: "Blog", minutes: 120, deadline: at("2027-01-02", "18:00"), deadlineExhibit: pickedId, postponed: 0, pastEvents: [] };
  // Overnight the 01-02 occurrence moved to 01-03; the 12-31 one stayed.
  const m = remapMorning(ex, [due("2026-12-31", "18:00"), due("2027-01-03", "18:00")], "2026-12-29");
  assert.equal(refreshDeadline(road, ex, m.exhibits).deadline, at("2027-01-03", "18:00"));
});

test("an entry added overnight is reported as added, not as changed", () => {
  const ex = buildExhibits("2026-12-29", night, "");
  const m = remapMorning(ex, [...night, ev("n1", "Dentist", "19:00", "20:00")], "2026-12-29");
  assert.deepEqual(m.changed, []);
  assert.equal(m.added.length, 1);
});
