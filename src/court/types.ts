// Shapes the judge works on (brief §6). Only code creates exhibits and facts.

export type RoadId = "A" | "B";

/** A calendar entry, already expanded (one occurrence = one exhibit). */
export interface CalendarExhibit {
  id: string; // E1, E2, ...
  kind: "calendar";
  raw: string; // title as read, cut at 120 chars. Display only: scoring never reads it.
  start: number; // epoch ms; for all-day events, local midnight of the first day
  end: number; // epoch ms, exclusive
  allDay: boolean;
  busy: boolean; // false for "free"/transparent
  status: "confirmed" | "tentative" | "cancelled";
  key?: string; // calendar uid + day, to find the same entry again in the morning
}

export interface StatementExhibit {
  id: string;
  kind: "statement";
  raw: string;
}

export type Exhibit = CalendarExhibit | StatementExhibit;

export interface Road {
  id: RoadId;
  taskId: string;
  name: string;
  minutes: number; // 15..180, travel included
  deadline: number | null; // epoch ms; date-only deadlines are 22:30 that day
  deadlineExhibit?: string;
  postponed: number; // 0, 1, 2, 3 (3 = 3 or more)
  pastEvents: string[]; // exhibit ids the owner picked from the last 14 days
}

export interface Slot {
  start: number;
  end: number;
}

export type DiaryFlag = "anchored" | "unsupported" | "conflict" | "number" | "stale";

export interface DiaryEntry {
  id: string; // A-D1
  road: RoadId;
  time: string; // HH:MM on the trial day
  text: string; // up to 140 chars
  exhibits: string[];
  assumption: string; // the made-up part, up to 60 chars, never empty
}

export type FactId = "F1" | "F2" | "F3";

export interface ImaginedClaim {
  id: string; // e.g. B-C2
  diary: string; // the D it rests on (own or opponent's)
  exhibits?: string[]; // allowed, but the claim still counts as imagined
  text: string;
}

export interface Brief {
  road: RoadId;
  facts: FactId[];
  imagined: ImaginedClaim[];
}

/** One judge answer for one claim. The judge is called twice (second time in reverse order). */
export interface JudgeRuling {
  claimId: string;
  accepted: boolean;
  quote: string; // verbatim piece of the cited D
  reason: string;
}
