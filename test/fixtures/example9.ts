// Brief §9: the demo case. Every event is made up.

import { COURT } from "../../src/court/config.ts";
import { zoned } from "../../src/court/time.ts";
import type { Brief, CalendarExhibit, DiaryEntry, Exhibit, JudgeRuling, Road } from "../../src/court/types.ts";

const tz = COURT.timeZone;
export const TRIAL = "2026-12-29";

export function at(date: string, hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return zoned(date, h * 60 + m, tz);
}

export function ev(
  id: string,
  raw: string,
  startDate: string,
  startTime: string,
  endDate: string,
  endTime: string,
  over: Partial<CalendarExhibit> = {},
): CalendarExhibit {
  return {
    id,
    kind: "calendar",
    raw,
    start: at(startDate, startTime),
    end: at(endDate, endTime),
    allDay: false,
    busy: true,
    status: "confirmed",
    ...over,
  };
}

export function allDay(id: string, raw: string, date: string): CalendarExhibit {
  return { ...ev(id, raw, date, "00:00", date, "00:00"), end: at(date, "00:00") + 86_400_000, allDay: true };
}

export function exhibits(): Exhibit[] {
  return [
    ev("E1", "Work", "2026-12-29", "08:30", "2026-12-29", "18:00"),
    ev("E2", "Dinner with a friend", "2026-12-29", "19:00", "2026-12-29", "20:00"),
    ev("E3", "Work", "2026-12-30", "08:30", "2026-12-30", "18:00"),
    ev("E4", "Year-end party", "2026-12-30", "18:30", "2026-12-30", "22:00"),
    ev("E5", "Family trip", "2026-12-31", "08:00", "2027-01-02", "21:00"),
    allDay("E6", "Blog post due", "2027-01-02"),
    { id: "E7", kind: "statement", raw: "Gym postponed 2 times, blog 0 times" },
    ev("E8", "Gym", "2026-12-27", "10:00", "2026-12-27", "11:00"),
    ev("E9", "Work", "2027-01-04", "08:30", "2027-01-04", "18:00"),
    ev("E10", "Work", "2027-01-05", "08:30", "2027-01-05", "18:00"),
  ];
}

export function roads(): { a: Road; b: Road } {
  return {
    a: { id: "A", taskId: "gym", name: "Gym", minutes: 100, deadline: null, postponed: 2, pastEvents: ["E8"] },
    b: {
      id: "B",
      taskId: "blog",
      name: "Blog draft",
      minutes: 120,
      deadline: at("2027-01-02", "22:30"),
      deadlineExhibit: "E6",
      postponed: 0,
      pastEvents: [],
    },
  };
}

export const diaries: DiaryEntry[] = [
  { id: "A-D1", road: "A", time: "20:15", text: "Right after dinner, off to the gym.", exhibits: ["E2"], assumption: "energy to move right away" },
  { id: "A-D2", road: "A", time: "21:55", text: "Body feels great, but the draft file stayed closed.", exhibits: ["E2"], assumption: "no energy left to write" },
  { id: "A-D3", road: "A", time: "22:20", text: "Next to the trip bag, thinking about the unwritten post.", exhibits: ["E5", "E6"], assumption: "thinking about it" },
  { id: "B-D1", road: "B", time: "20:15", text: "Back home, sitting at the desk.", exhibits: ["E2"], assumption: "sat down right away" },
  { id: "B-D2", road: "B", time: "21:10", text: "After a full workday, stuck at the second paragraph.", exhibits: ["E1", "E2"], assumption: "tired, so stuck" },
  { id: "B-D3", road: "B", time: "22:15", text: "A rough but finished draft exists.", exhibits: ["E6"], assumption: "finished in time" },
];

/** A raises F3 (and in the fixed answers, every fact it may raise). */
export function briefs(allFacts = true): { a: Brief; b: Brief } {
  return {
    a: {
      road: "A",
      facts: allFacts ? ["F1", "F2", "F3"] : ["F3"],
      imagined: [{ id: "A-C1", diary: "B-D2", text: "Writing may stall that evening." }],
    },
    b: {
      road: "B",
      facts: ["F1", "F2"],
      imagined: [
        { id: "B-C1", diary: "A-D3", text: "Even after the gym, the unwritten post stays on your mind." },
        { id: "B-C2", diary: "B-D3", text: "400 subscribers are waiting." },
      ],
    },
  };
}

/** Fixed judge answers: accept everything that reaches the judge, quoting the cited entry. */
export function judgeAcceptAll(claimIds: string[], quoteFor: (id: string) => string): JudgeRuling[] {
  return claimIds.map((claimId) => ({ claimId, accepted: true, quote: quoteFor(claimId), reason: "Follows from the day as written." }));
}
