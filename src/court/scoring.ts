// The 90 points code computes, the 10 imagined points, and the decision (brief §7).

import { COURT } from "./config.ts";
import { addDays, daysBetween, localDate, localHHMM, zoned } from "./time.ts";
import { blocks, bothFit, calendarOnly, earliestFit, earliestFitAvoiding, fitRoad, longestUsable } from "./slots.ts";
import type {
  Brief,
  CalendarExhibit,
  DiaryEntry,
  DiaryFlag,
  Exhibit,
  FactId,
  JudgeRuling,
  Road,
  RoadId,
  Slot,
} from "./types.ts";

const tz = COURT.timeZone;

// ---------- 7-2: before the trial, 60 points ----------

export interface PreScore {
  room: number;
  waitLoss: number;
  postponed: number;
  total: number;
  fits: boolean;
}

export function preScore(trialDate: string, exhibits: Exhibit[], road: Road): PreScore {
  const fits = fitRoad(trialDate, exhibits, road) !== null;
  let room = 0;
  if (fits) {
    const slack = longestUsable(trialDate, exhibits, road.deadline) - road.minutes;
    room = COURT.room.find((r) => slack >= r.minSlack)?.points ?? 0;
  }
  let waitLoss = 0;
  if (road.deadline !== null) {
    const days = daysBetween(trialDate, localDate(road.deadline, tz));
    waitLoss = COURT.waitLoss.find((w) => days <= w.maxDays)?.points ?? 0;
  }
  const postponed = COURT.postponed[Math.min(Math.max(road.postponed, 0), 3)];
  return { room, waitLoss, postponed, total: room + waitLoss + postponed, fits };
}

// ---------- 7-3: facts, 30 points ----------

/** Days after the trial day, up to the deadline day (or 7 days), on which the road fits. */
export function laterFitDays(trialDate: string, exhibits: Exhibit[], road: Road): string[] {
  let last = addDays(trialDate, COURT.lookaheadDays);
  if (road.deadline !== null) {
    const dd = localDate(road.deadline, tz);
    if (daysBetween(dd, last) > 0) last = dd;
  }
  const days: string[] = [];
  for (let d = addDays(trialDate, 1); daysBetween(d, last) >= 0; d = addDays(d, 1)) {
    if (fitRoad(d, exhibits, road)) days.push(d);
  }
  return days;
}

export interface FactResult {
  road: RoadId;
  fact: FactId;
  points: number;
  holds: boolean;
  sentence: string; // fixed template, written by code
}

export function evaluateFact(
  fact: FactId,
  trialDate: string,
  exhibits: Exhibit[],
  road: Road,
  other: Road,
): FactResult {
  if (fact === "F1") {
    const n = laterFitDays(trialDate, exhibits, road).length;
    const points = n < COURT.f1ByDays.length ? COURT.f1ByDays[n] : 0;
    return {
      road: road.id,
      fact,
      points,
      holds: points > 0,
      sentence:
        n === 0
          ? `No later day before the deadline has room for ${road.minutes} minutes.`
          : `${n} later day(s) still have room for ${road.minutes} minutes.`,
    };
  }
  if (fact === "F2") {
    const days = laterFitDays(trialDate, exhibits, other);
    const points = days.length >= 1 ? COURT.f2Points : 0;
    return {
      road: road.id,
      fact,
      points,
      holds: points > 0,
      sentence:
        days.length >= 1
          ? `The other task fits on ${days.length} later day(s), first on ${days[0]}.`
          : `The other task fits on no later day.`,
    };
  }
  if (fact !== "F3") throw new Error(`unknown fact ${String(fact)}`);
  // F3: only with past events the owner picked.
  const picked = calendarOnly(exhibits).filter((e) => road.pastEvents.includes(e.id));
  if (picked.length === 0) {
    return { road: road.id, fact, points: 0, holds: false, sentence: "No past event was picked, so this can't be heard." };
  }
  const lastDate = picked.map((e) => localDate(e.start, tz)).sort().at(-1)!;
  const gap = daysBetween(lastDate, trialDate);
  const holds = gap > COURT.f3StaleAfterDays;
  return {
    road: road.id,
    fact,
    points: holds ? COURT.f3Points : 0,
    holds,
    sentence: holds
      ? `The last picked event was ${gap} days before the trial.`
      : `Not supported: the calendar has an event on ${lastDate}.`,
  };
}

// ---------- 6-4: diary checks ----------

/** Digits that are part of record ids (E3, A-D2, B-C1, F1) are not numbers. */
function numbersIn(text: string): string[] {
  return text.replace(/\b(?:[AB]-[DC]\d+|E\d+|F[123])\b/g, " ").match(/\d+/g) ?? [];
}

/** Numbers the case and the exhibits contain. Anything else in a diary or claim is made up. */
export function knownNumbers(exhibits: Exhibit[], roads: Road[], extra: string[] = []): Set<string> {
  const known = new Set<string>();
  const add = (s: string) => numbersIn(s).forEach((n) => known.add(String(Number(n))));
  for (const r of roads) {
    add(`${r.minutes} ${r.postponed} ${r.name}`);
    if (r.deadline !== null) add(`${localDate(r.deadline, tz)} ${localHHMM(r.deadline, tz)}`);
  }
  for (const e of exhibits) {
    add(e.raw);
    if (e.kind === "calendar") {
      add(`${localDate(e.start, tz)} ${localHHMM(e.start, tz)} ${localDate(e.end, tz)} ${localHHMM(e.end, tz)}`);
    }
  }
  extra.forEach(add);
  return known;
}

export function hasUnknownNumber(text: string, known: Set<string>): boolean {
  return numbersIn(text).some((n) => !known.has(String(Number(n))));
}

export function diaryFlags(
  entry: DiaryEntry,
  trialDate: string,
  exhibits: Exhibit[],
  known: Set<string>,
  stale: Set<string> = new Set(),
): DiaryFlag[] {
  const flags: DiaryFlag[] = [];
  const ids = new Set(exhibits.map((e) => e.id));
  if (entry.exhibits.length > 0 && entry.exhibits.every((id) => ids.has(id))) flags.push("anchored");
  else flags.push("unsupported");

  const [h, m] = entry.time.split(":").map(Number);
  const at = zoned(trialDate, h * 60 + m, tz);
  const minute = h * 60 + m;
  const outsideDay = minute < COURT.dayStart || minute > COURT.dayEnd;
  const clash = calendarOnly(exhibits).some((e) => blocks(e) && e.start <= at && at < e.end);
  if (clash || outsideDay) flags.push("conflict");

  if (hasUnknownNumber(`${entry.text} ${entry.assumption}`, known)) flags.push("number");
  if (entry.exhibits.some((id) => stale.has(id))) flags.push("stale");
  return flags;
}

// ---------- 7-3: imagined claims, 10 points ----------

export interface ImaginedResult {
  claimId: string;
  points: number;
  heard: boolean; // false = filtered by code, never sent to the judge
  reason: string;
}

/** Which claims may go to the judge. Returns the filtered-out ones with a reason. */
export function screenImagined(
  brief: Brief,
  diaries: DiaryEntry[],
  flagsById: Map<string, DiaryFlag[]>,
  known: Set<string>,
): { send: string[]; dropped: ImaginedResult[] } {
  const send: string[] = [];
  const dropped: ImaginedResult[] = [];
  brief.imagined.forEach((c, i) => {
    const drop = (reason: string) => dropped.push({ claimId: c.id, points: 0, heard: false, reason });
    if (i >= COURT.imaginedClaimsPerRoad) return drop("Over the limit of imagined claims.");
    const d = diaries.find((x) => x.id === c.diary);
    if (!d) return drop("Cites a diary entry that doesn't exist.");
    const flags = flagsById.get(d.id) ?? [];
    if (flags.some((f) => f !== "anchored")) return drop(`The cited entry is marked ${flags.filter((f) => f !== "anchored").join(", ")}.`);
    if (hasUnknownNumber(c.text, known)) return drop("A number with no basis.");
    send.push(c.id);
  });
  return { send, dropped };
}

/** Points for claims the judge heard: accepted in both rounds, each with a verbatim quote. */
export function scoreHeard(
  brief: Brief,
  heard: string[],
  diaries: DiaryEntry[],
  round1: JudgeRuling[],
  round2: JudgeRuling[],
): ImaginedResult[] {
  return heard.map((claimId) => {
    const claim = brief.imagined.find((c) => c.id === claimId)!;
    const d = diaries.find((x) => x.id === claim.diary)!;
    const body = `${d.text}\n${d.assumption}`;
    const r1 = round1.find((r) => r.claimId === claimId);
    const r2 = round2.find((r) => r.claimId === claimId);
    if (!r1 || !r2) return { claimId, points: 0, heard: true, reason: "The judge gave no ruling." };
    if (r1.accepted !== r2.accepted) return { claimId, points: 0, heard: true, reason: "The two rulings disagree." };
    if (!r1.accepted) return { claimId, points: 0, heard: true, reason: r1.reason };
    // The judge is asked for a fragment of at least 4 characters copied from the entry.
    const quoted = [r1, r2].every((r) => r.quote.trim().length >= 4 && body.includes(r.quote));
    if (!quoted) return { claimId, points: 0, heard: true, reason: "The quote isn't in the cited entry." };
    return { claimId, points: COURT.imaginedPerClaim, heard: true, reason: r1.reason };
  });
}

export function imaginedTotal(results: ImaginedResult[]): number {
  return Math.min(COURT.imaginedCapPerRoad, results.reduce((s, r) => s + r.points, 0));
}

// ---------- 7-4: the decision ----------

export type Method = "full" | "summary" | "short" | "adjourned";

/** What flipped the pre-trial order: an upheld fact, accepted imagined claims, or the rule that decided. */
export type ChangeCause = FactId | "imagined" | "fit" | "shorter" | "urgent";

export interface RoadScore {
  road: RoadId;
  pre: PreScore;
  facts: FactResult[];
  factPoints: number;
  imagined: ImaginedResult[];
  imaginedPoints: number;
  total: number;
}

export interface Verdict {
  method: Method;
  winner: RoadId | null;
  slot: Slot | null;
  short: boolean; // the 15-minute version
  close: boolean; // decided by the close-call rule
  reasonRule: 1 | 2 | 3 | 4 | 5;
  scores: Record<RoadId, RoadScore>;
  changedBy: ChangeCause[]; // what flipped the pre-trial order (empty if it held)
  loserNext: Slot | null; // first fit for the other task in the next 7 days
  bothPossible: [Slot, Slot] | null;
  alsoToday: Slot | null; // where the other task still fits today, after the winner's slot
}

export function scoreRoad(
  trialDate: string,
  exhibits: Exhibit[],
  road: Road,
  other: Road,
  brief: Brief | null,
  imagined: ImaginedResult[],
): RoadScore {
  const pre = preScore(trialDate, exhibits, road);
  // The same fact counts once; anything that is not F1/F2/F3 is ignored (never scored as F3).
  const raised = [...new Set(brief?.facts ?? [])].filter((f): f is FactId => f === "F1" || f === "F2" || f === "F3");
  const facts = raised.map((f) => evaluateFact(f, trialDate, exhibits, road, other));
  const factPoints = facts.reduce((s, f) => s + f.points, 0);
  const imaginedPoints = imaginedTotal(imagined);
  return { road: road.id, pre, facts, factPoints, imagined, imaginedPoints, total: pre.total + factPoints + imaginedPoints };
}

export function decide(
  trialDate: string,
  exhibits: Exhibit[],
  a: Road,
  b: Road,
  scores: Record<RoadId, RoadScore>,
  method: Exclude<Method, "short" | "adjourned"> = "full",
): Verdict {
  const roads = { A: a, B: b };
  const fitA = fitRoad(trialDate, exhibits, a);
  const fitB = fitRoad(trialDate, exhibits, b);
  const base = {
    scores,
    bothPossible: bothFit(trialDate, exhibits, a, b),
  };
  // Who wins on these totals when both fit: a gap of closeMargin or more, else the shorter task, then the first listed.
  const shorter: RoadId = b.minutes < a.minutes ? "B" : "A";
  const byPoints = (gapAoverB: number): RoadId => (Math.abs(gapAoverB) >= COURT.closeMargin ? (gapAoverB > 0 ? "A" : "B") : shorter);
  const finish = (winner: RoadId | null, slot: Slot | null, rule: Verdict["reasonRule"], extra: Partial<Verdict> = {}): Verdict => {
    const loser: RoadId | null = winner === null ? null : winner === "A" ? "B" : "A";
    const preLeader = byPoints(scores.A.pre.total - scores.B.pre.total);
    // Only when the pre-trial leader lost: by points (upheld facts, accepted imagined claims) or by a rule.
    const flipped = winner !== null && preLeader !== winner;
    const withoutImagined = (w: RoadId) => {
      const gap = scores[w].total - scores[w].imaginedPoints - scores[w === "A" ? "B" : "A"].total;
      return byPoints(w === "A" ? gap : -gap);
    };
    const changedBy: ChangeCause[] = !flipped
      ? []
      : rule === 2
        ? [
            ...scores[winner].facts.filter((f) => f.points > 0).map((f) => f.fact),
            // Imagined claims count as a cause only when the winner would not have won without them.
            ...(scores[winner].imaginedPoints > 0 && withoutImagined(winner) !== winner ? (["imagined"] as const) : []),
          ]
        : rule === 1
          ? ["fit"]
          : rule === 3
            ? [...scores[winner].facts.filter((f) => f.points > 0).map((f) => f.fact), "shorter"]
            : ["urgent"];
    return {
      method: winner === null ? "adjourned" : method,
      winner,
      slot,
      short: false,
      close: false,
      reasonRule: rule,
      changedBy,
      loserNext: loser ? nextFit(trialDate, exhibits, roads[loser]) : null,
      alsoToday:
        loser && slot && base.bothPossible
          ? earliestFitAvoiding(trialDate, exhibits, roads[loser].minutes, roads[loser].deadline, slot)
          : null,
      ...base,
      ...extra,
    };
  };

  if (fitA && !fitB) return finish("A", fitA, 1);
  if (fitB && !fitA) return finish("B", fitB, 1);
  if (fitA && fitB) {
    const diff = scores.A.total - scores.B.total;
    if (Math.abs(diff) >= COURT.closeMargin) return diff > 0 ? finish("A", fitA, 2) : finish("B", fitB, 2);
    const w = shorter;
    return finish(w, w === "A" ? fitA : fitB, 3, { close: true });
  }

  // Neither fits: try the 15-minute version.
  const urgency = (r: RoadId) => scores[r].pre.waitLoss + scores[r].pre.postponed;
  const order: RoadId[] = ["A", "B"].sort((x, y) => {
    const u = urgency(y as RoadId) - urgency(x as RoadId);
    if (u !== 0) return u;
    const m = roads[x as RoadId].minutes - roads[y as RoadId].minutes;
    if (m !== 0) return m;
    return x === "A" ? -1 : 1;
  }) as RoadId[];
  for (const r of order) {
    const slot = earliestFit(trialDate, exhibits, COURT.shortTaskMinutes, roads[r].deadline);
    if (slot) return { ...finish(r, slot, 4), method: "short", short: true };
  }
  return finish(null, null, 5);
}

/** First placement for a road in the 7 days after the trial day. */
export function nextFit(trialDate: string, exhibits: Exhibit[], road: Road): Slot | null {
  for (let i = 1; i <= COURT.lookaheadDays; i++) {
    const s = fitRoad(addDays(trialDate, i), exhibits, road);
    if (s) return s;
  }
  return null;
}

// ---------- helpers for intake (brief §3) ----------

export type IntakeAdvice = "both-fit" | "neither-fits" | "trial";

export function intakeAdvice(trialDate: string, exhibits: Exhibit[], a: Road, b: Road): IntakeAdvice {
  if (bothFit(trialDate, exhibits, a, b)) return "both-fit";
  if (!fitRoad(trialDate, exhibits, a) && !fitRoad(trialDate, exhibits, b)) return "neither-fits";
  return "trial";
}

/** Exhibits whose times or status changed (or vanished) between night and morning. */
export function changedExhibits(night: CalendarExhibit[], morning: CalendarExhibit[]): Set<string> {
  const changed = new Set<string>();
  const key = (e: CalendarExhibit) => `${e.start}|${e.end}|${e.allDay}|${e.busy}|${e.status}`;
  for (const e of night) {
    const m = morning.find((x) => x.id === e.id);
    if (!m || key(m) !== key(e)) changed.add(e.id);
  }
  return changed;
}
