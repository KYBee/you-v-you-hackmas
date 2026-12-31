// One trial from a saved case to a verdict page (brief §3, §4-2, §10).
// Everything that touches Sprites or a model comes in through `deps`, so the
// failure rows of §10 can be tested with fake answers.

import { COURT } from "../court/config.ts";
import { buildExhibits, pick, remapMorning, statementFor } from "../court/exhibits.ts";
import { intakeAdvice } from "../court/scoring.ts";
import { localDate, localHHMM, zoned } from "../court/time.ts";
import { hold, type HearingInput } from "../court/trial.ts";
import type { Brief, CalendarExhibit, DiaryEntry, Exhibit, JudgeRuling, Road, RoadId } from "../court/types.ts";
import type { CalendarEntry } from "../calendar/ical.ts";
import { parseAnswer } from "../model/claude.ts";
import { claimsJob, diaryJob, intakeJob, judgeJob, objectionJob, reasonsJob, starterJob, type Job, type JudgeItem } from "../model/prompts.ts";
import { reasonsOk, toDiary } from "../model/validate.ts";
import { renderAdjourned, renderPage } from "../ui/render.ts";
import { S } from "../ui/strings.ts";

const tz = COURT.timeZone;
export const MAX_CALLS = 18;

// ---------- the saved case (what the intake screen writes) ----------

export type DeadlineInput = { kind: "none" } | { kind: "date"; date: string } | { kind: "event"; raw: string; date: string };

export interface RoadInput {
  name: string; // up to 60 chars
  minutes: number; // 15..180
  deadline: DeadlineInput;
  postponed: number; // 0..3
  pastEvents: { raw: string; date: string }[]; // picked from the last 14 days
}

export interface CaseInput {
  trialDate: string;
  note: string; // up to 200 chars
  roads: { A: RoadInput; B: RoadInput };
  screened?: { decision: "accept"; at: string }; // set by the intake screen after its one model check
}

/** A real calendar date written YYYY-MM-DD (2026-13-45 is not one). */
export function isDate(d: unknown): d is string {
  return typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d);
}

export function validateCase(c: CaseInput): string[] {
  const errs: string[] = [];
  if (!isDate(c?.trialDate)) errs.push("trial date");
  if (typeof (c?.note ?? "") !== "string" || (c?.note ?? "").length > 200) errs.push("note longer than 200");
  for (const side of ["A", "B"] as const) {
    const r = c?.roads?.[side];
    if (!r) {
      errs.push(`${side}: missing`);
      continue;
    }
    if (typeof r.name !== "string" || !r.name.trim() || r.name.length > 60) errs.push(`${side}: name 1-60 chars`);
    if (!(Number.isInteger(r.minutes) && r.minutes >= 15 && r.minutes <= 180)) errs.push(`${side}: minutes 15-180`);
    if (!(Number.isInteger(r.postponed) && r.postponed >= 0 && r.postponed <= 3)) errs.push(`${side}: postponed 0-3`);
    const d = r.deadline as DeadlineInput | undefined;
    if (!d || !["none", "date", "event"].includes(d.kind)) errs.push(`${side}: deadline`);
    else if (d.kind === "date" && !isDate(d.date)) errs.push(`${side}: deadline date`);
    else if (d.kind === "event" && (!isDate(d.date) || typeof d.raw !== "string" || !d.raw)) errs.push(`${side}: pick the deadline event`);
    if (!Array.isArray(r.pastEvents) || r.pastEvents.some((p) => !isDate(p?.date) || typeof p?.raw !== "string" || !p.raw)) errs.push(`${side}: past events`);
  }
  const [na, nb] = [c?.roads?.A?.name, c?.roads?.B?.name];
  if (typeof na === "string" && typeof nb === "string" && na.trim() && na.trim().toLowerCase() === nb.trim().toLowerCase()) errs.push("the two tasks need different names");
  return errs;
}

export const EXAMPLE_CASE: CaseInput = {
  trialDate: "2026-12-29",
  note: "",
  roads: {
    A: { name: "Gym", minutes: 100, deadline: { kind: "none" }, postponed: 2, pastEvents: [{ raw: "Gym", date: "2026-12-27" }] },
    B: { name: "Blog draft", minutes: 120, deadline: { kind: "event", raw: "Blog post due", date: "2027-01-02" }, postponed: 0, pastEvents: [] },
  },
};

/** A record could not be stored on court-main. */
class RecordError extends Error {}

/** The two road Sprites of one run; cleanup deletes only these. */
export const roadNamesFor = (trialDate: string, attempt: number): string[] => [`road-a-${trialDate}-${attempt}`, `road-b-${trialDate}-${attempt}`];

const eventDeadline = (e: CalendarExhibit) => (e.allDay ? zoned(localDate(e.start, tz), COURT.deadlineMinuteOfDay, tz) : e.start);

/**
 * After the morning re-check: a deadline taken from a calendar event follows that event if it moved,
 * to another time or to another day (the same calendar uid, found once). If the event is gone,
 * the night's deadline stays (its exhibit is already marked as changed).
 */
export function refreshDeadline(r: Road, night: Exhibit[], morning: Exhibit[]): Road {
  if (!r.deadlineExhibit) return r;
  const cal = (xs: Exhibit[]) => xs.filter((x): x is CalendarExhibit => x.kind === "calendar");
  const uid = (x: CalendarExhibit) => (x.key ? x.key.slice(0, x.key.lastIndexOf("|")) : `#${x.id}`);
  const before = cal(night).find((x) => x.id === r.deadlineExhibit);
  const same = cal(morning).find((x) => x.id === r.deadlineExhibit);
  // Same event, new day: other occurrences of a recurring event keep their night keys, so skip those.
  const nightKeys = new Set(cal(night).map((x) => x.key));
  // An event without a UID can't be followed: any other UID-less event would match it.
  const moved = before && uid(before) ? cal(morning).filter((x) => uid(x) === uid(before) && !nightKeys.has(x.key)) : [];
  const e = same ?? (moved.length === 1 ? moved[0] : undefined);
  return e ? { ...r, deadline: eventDeadline(e) } : r;
}

export function resolveRoads(c: CaseInput, exhibits: Exhibit[]): { a: Road; b: Road } {
  const make = (id: RoadId, r: RoadInput): Road => {
    let deadline: number | null = null;
    let deadlineExhibit: string | undefined;
    if (r.deadline.kind === "date") deadline = zoned(r.deadline.date, COURT.deadlineMinuteOfDay, tz);
    if (r.deadline.kind === "event") {
      const e = pick(exhibits, r.deadline.raw, r.deadline.date);
      deadline = eventDeadline(e);
      deadlineExhibit = e.id;
    }
    return {
      id,
      name: r.name,
      minutes: r.minutes,
      deadline,
      deadlineExhibit,
      postponed: r.postponed,
      pastEvents: r.pastEvents.map((p) => pick(exhibits, p.raw, p.date).id),
    };
  };
  return { a: make("A", c.roads.A), b: make("B", c.roads.B) };
}

function checkClaims(x: any) {
  if (!Array.isArray(x?.facts) || !Array.isArray(x?.imagined)) throw new Error("claims shape");
  return {
    facts: x.facts.filter((f: any) => f && ["F1", "F2", "F3"].includes(f.id)),
    imagined: x.imagined.filter((i: any) => typeof i?.diary === "string" && typeof i?.text === "string" && i.text.trim() !== "").slice(0, 2),
  };
}

// ---------- dependencies ----------

export interface RunOut {
  code: number;
  stdout: string;
  stderr: string;
}

export interface Deps {
  readCalendar(): Promise<CalendarEntry[]>; // throws when the calendar can't be read
  courtAsk(job: Job): Promise<RunOut>;
  prepareRoad(name: string): Promise<void>; // fork + checks; throws on failure
  roadJob(name: string, job: Job, tag: string): Promise<RunOut>;
  destroyRoad(name: string): Promise<boolean>; // true when gone from the list
  save(name: string, kind: string, data: unknown): Promise<void>;
  writePage(html: string): Promise<void>;
  sleep(ms: number): Promise<void>;
  log(step: string, detail?: unknown): void;
}

export interface RunOptions {
  caseInput: CaseInput;
  attempt: number;
  calendarTries?: number; // brief §10: 3 reads
  calendarGapMs?: number; // 5 minutes apart
}

export interface TrialResult {
  outcome: "verdict" | "adjourned-calendar" | "adjourned-picked-event" | "rejected-intake" | "intake-check-failed";
  method?: string;
  notices: string[];
  winner?: string | null;
  before?: [number, number];
  after?: [number, number];
  roadsDeleted: Record<string, boolean>;
  calls: number;
}

// ---------- the run ----------

export async function runTrial(deps: Deps, opts: RunOptions): Promise<TrialResult> {
  const { caseInput: c, attempt } = opts;
  const TRIAL = c.trialDate;
  const { log } = deps;
  let calls = 0;
  const notices: string[] = [];
  const roadsDeleted: Record<string, boolean> = {};

  async function ask<T>(label: string, run: () => Promise<RunOut>, check?: (d: any) => T): Promise<T | null> {
    for (let i = 1; i <= 2; i++) {
      if (calls >= MAX_CALLS) {
        log("call-limit", label);
        return null;
      }
      calls++;
      let r: RunOut;
      try {
        r = await run();
      } catch (e) {
        log("model-failed", { label, attempt: i, error: String(e).slice(0, 160) });
        continue;
      }
      const ans = parseAnswer<any>(r.stdout);
      if (!ans.ok) {
        log("model-failed", { label, attempt: i, error: ans.error });
        continue;
      }
      try {
        const out = check ? check(ans.data) : (ans.data as T);
        log("model", { label, attempt: i, calls });
        return out;
      } catch (e) {
        log("model-bad-shape", { label, attempt: i, error: String(e).slice(0, 160) });
      }
    }
    return null;
  }

  // §10: read the calendar up to 3 times, 5 minutes apart; then adjourn.
  async function readCalendar(): Promise<CalendarEntry[] | null> {
    const tries = opts.calendarTries ?? 3;
    for (let i = 1; i <= tries; i++) {
      try {
        return await deps.readCalendar();
      } catch (e) {
        log("calendar-failed", { try: i, error: String(e).slice(0, 160) });
        if (i < tries) await deps.sleep(opts.calendarGapMs ?? 5 * 60_000);
      }
    }
    return null;
  }

  const fetchedAt = new Date().toISOString();
  const entries = await readCalendar();
  if (!entries) {
    notices.push(S.calendarUnreadable);
    await deps.save("10-verdict", "verdict", { method: "adjourned", reason: "calendar-unreadable", notices });
    await deps.writePage(renderAdjourned(TRIAL, S.calendarUnreadable));
    return { outcome: "adjourned-calendar", method: "adjourned", notices, roadsDeleted, calls };
  }
  if (entries.length === 0) notices.push(S.emptyCalendar);

  const exhibits = buildExhibits(TRIAL, entries, statementFor({ name: c.roads.A.name, postponed: c.roads.A.postponed } as Road, { name: c.roads.B.name, postponed: c.roads.B.postponed } as Road));
  let roads: { a: Road; b: Road };
  try {
    roads = resolveRoads(c, exhibits);
  } catch (e) {
    // A deadline or past event picked at intake is no longer on the calendar: adjourn, nothing is forked.
    if (!String(e).includes("no exhibit")) throw e;
    notices.push(S.pickedEventGone);
    await deps.save("10-verdict", "verdict", { method: "adjourned", reason: "picked-event-gone", notices });
    await deps.writePage(renderAdjourned(TRIAL, S.pickedEventGone));
    return { outcome: "adjourned-picked-event", method: "adjourned", notices, roadsDeleted, calls };
  }
  const { a, b } = roads;
  // Exhibit ids only: calendar titles stay out of the run log.
  log("exhibits", exhibits.map((e) => e.id));

  const intake = c.screened
    ? { decision: c.screened.decision, selfHarmSignal: false }
    : await ask<{ decision: string; selfHarmSignal: boolean }>("intake", () => deps.courtAsk(intakeJob(a, b, c.note)), (x) => {
        if (!["accept", "reject", "unclear"].includes(x?.decision) || typeof x?.selfHarmSignal !== "boolean") throw new Error("intake shape");
        return x;
      });
  log("intake", { decision: intake?.decision, advice: intakeAdvice(TRIAL, exhibits, a, b) });
  if (intake?.decision !== "accept" || intake.selfHarmSignal) {
    notices.push(S.intakeRejected);
    // No answer at all is a failure of the check, not a refusal: the runner exits 1 for it.
    return { outcome: intake ? "rejected-intake" : "intake-check-failed", notices, roadsDeleted, calls };
  }
  await deps.save("01-case", "case", { trialDate: TRIAL, timeZone: tz, input: c, roads: { A: a, B: b }, stage: "intake" });
  await deps.save("02-exhibits", "exhibit", { fetchedAt, source: "demo-calendar (public)", exhibits });

  // ---- two roads ----
  const roadNames = roadNamesFor(TRIAL, attempt);
  const saveRecord = (name: string, kind: string, data: unknown) =>
    deps.save(name, kind, data).catch((e) => {
      throw new RecordError(`${name}: ${String(e).slice(0, 200)}`);
    });
  let diaries: DiaryEntry[] = [];
  let briefs: { a: Brief; b: Brief } | null = null;
  const starters: Record<RoadId, string[]> = { A: [], B: [] };
  const objections: Record<RoadId, { claimId: string; reason: string } | null> = { A: null, B: null };
  const prepared: string[] = [];
  try {
    // Wait for every fork attempt to settle, so a late fork can't escape the cleanup below.
    const prep = await Promise.allSettled(
      roadNames.map(async (n) => {
        prepared.push(n);
        await deps.prepareRoad(n);
      }),
    );
    const bad = prep.find((p) => p.status === "rejected") as PromiseRejectedResult | undefined;
    if (bad) throw bad.reason;
    const sides: [RoadId, string, Road, Road][] = [
      ["A", roadNames[0], a, b],
      ["B", roadNames[1], b, a],
    ];
    const lived = await Promise.all(
      sides.map(([s, n, own, other]) =>
        ask<DiaryEntry[]>(`diary-${s}`, () => deps.roadJob(n, diaryJob(s, TRIAL, own, other, exhibits, c.note), `diary-${s}`), (d) => toDiary(s, d)),
      ),
    );
    if (lived.some((d) => d === null)) throw new Error("a road did not come back with a diary");
    diaries = lived.flat() as DiaryEntry[];
    await saveRecord("03-diaries", "diary", diaries);

    const st = await Promise.all(
      sides.map(([s, n, own]) =>
        ask<{ lines: string[] }>(`starter-${s}`, () => deps.roadJob(n, starterJob(s, own, exhibits), `starter-${s}`), (x) => {
          if (!Array.isArray(x?.lines) || x.lines.length > 30 || x.lines.some((l: unknown) => typeof l !== "string")) throw new Error("starter shape");
          return x;
        }),
      ),
    );
    starters.A = st[0]?.lines ?? [];
    starters.B = st[1]?.lines ?? [];
    await saveRecord("04-starters", "starter", starters);

    const cl = await Promise.all(
      sides.map(([s, n, own, other]) =>
        ask<{ facts: { id: string; note: string }[]; imagined: { diary: string; text: string }[] }>(
          `claims-${s}`,
          () => deps.roadJob(n, claimsJob(s, own, other, exhibits, diaries, own.pastEvents.length > 0), `claims-${s}`),
          checkClaims,
        ),
      ),
    );
    if (cl.some((x) => x === null)) throw new Error("a road did not come back with claims");
    const toBrief = (s: RoadId, x: NonNullable<(typeof cl)[number]>): Brief => ({
      road: s,
      facts: x.facts.map((f) => f.id as "F1" | "F2" | "F3"),
      imagined: x.imagined.map((y, i) => ({ id: `${s}-C${i + 1}`, diary: y.diary, text: y.text })),
    });
    briefs = { a: toBrief("A", cl[0]!), b: toBrief("B", cl[1]!) };
    await saveRecord("05-claims", "claim", { briefs, notes: { A: cl[0]!.facts, B: cl[1]!.facts } });

    const ob = await Promise.all(
      sides.map(([s, n, own]) => {
        const theirs = (s === "A" ? briefs!.b : briefs!.a).imagined;
        return ask<{ claimId: string; reason: string }>(`objection-${s}`, () => deps.roadJob(n, objectionJob(s, own, theirs, diaries), `objection-${s}`), (o) => {
          if (typeof o?.claimId !== "string" || typeof o?.reason !== "string") throw new Error("objection shape");
          return o.claimId && !theirs.some((t) => t.id === o.claimId) ? { claimId: "", reason: "" } : o;
        });
      }),
    );
    objections.A = ob[0]?.claimId ? ob[0] : null;
    objections.B = ob[1]?.claimId ? ob[1] : null;
    await saveRecord("06-objections", "objection", objections);
  } catch (e) {
    // A record that court-main could not store is not a road failure: stop the run (roads are still deleted below).
    if (e instanceof RecordError) throw e;
    log("roads-error", String(e).slice(0, 300));
    // §10: a road failed after one retry → summary judgment on the 60 points only.
    briefs = null;
    diaries = [];
    notices.push(S.summary);
  } finally {
    for (const n of prepared) {
      try {
        roadsDeleted[n] = await deps.destroyRoad(n);
      } catch (e) {
        roadsDeleted[n] = false;
        log("delete-error", { name: n, error: String(e).slice(0, 160) });
      }
    }
    if (Object.values(roadsDeleted).some((x) => !x)) notices.push(S.roadNotDeleted);
    // A failed save here must not hide the error that ended the try block.
    await deps.save("07-roads", "attempt", { roads: roadNames, deleted: roadsDeleted, at: new Date().toISOString() }).catch((e) => log("save-failed", { name: "07-roads", error: String(e).slice(0, 160) }));
  }

  // ---- hearing ----
  const objectionFor = (id: string) => [objections.A, objections.B].find((o) => o?.claimId === id)?.reason ?? null;
  const base: HearingInput = { trialDate: TRIAL, exhibits, a, b, diaries, briefs, judge: null };
  const sent = briefs ? hold(base).sentToJudge : [];
  const all = briefs ? [...briefs.a.imagined, ...briefs.b.imagined] : [];
  const rounds: Record<1 | 2, JudgeRuling[]> = { 1: [], 2: [] };
  let judgeOk = true;
  for (const round of sent.length ? ([1, 2] as const) : []) {
    const order = round === 1 ? sent : [...sent].reverse();
    const items: JudgeItem[] = order.map((id, i) => {
      const x = all.find((y) => y.id === id)!;
      const d = diaries.find((y) => y.id === x.diary)!;
      return { key: `K${i + 1}`, claim: x.text, entry: d.text, madeUp: d.assumption, objection: objectionFor(id) };
    });
    const ans = await ask<{ rulings: { key: string; notInEntry: string[]; accepted: boolean; quote: string; reason: string }[] }>(
      `judge-${round}`,
      () => deps.courtAsk(judgeJob(items)),
      (j) => {
        if (!Array.isArray(j?.rulings) || j.rulings.some((r: any) => !/^K\d+$/.test(r?.key) || typeof r.accepted !== "boolean" || !Array.isArray(r.notInEntry) || typeof r.quote !== "string" || typeof r.reason !== "string")) throw new Error("judge shape");
        return j;
      },
    );
    if (!ans) {
      judgeOk = false;
      break;
    }
    rounds[round] = ans.rulings
      .map((r) => ({ claimId: order[Number(r.key.slice(1)) - 1], accepted: r.accepted && r.notInEntry.length === 0, quote: r.quote, reason: r.reason }))
      .filter((r) => r.claimId);
  }
  // §10: judge failed after one retry → imagined points 0 for both; facts stay (code decides them).
  if (!judgeOk) notices.push(S.judgeFailed);
  await deps.save("08-rulings", "ruling", { sent, rounds, judgeOk });

  // ---- morning re-check (§10): recompute everything on the morning calendar ----
  let changed: string[] = [];
  let hearingExhibits = exhibits;
  const again = await readCalendar();
  if (again) {
    const m = remapMorning(exhibits, again, TRIAL);
    changed = m.changed;
    hearingExhibits = m.exhibits;
    // A new entry can change the verdict too; it is not "stale", but the page should say the calendar changed.
    if (changed.length || m.added.length) notices.push(S.changedOvernight);
  } else {
    notices.push(S.morningUnread);
  }
  await deps.save("09-recheck", "recheck", { at: new Date().toISOString(), read: !!again, changed, exhibits: hearingExhibits });

  const judge = judgeOk && sent.length ? (_ids: string[], round: 1 | 2) => rounds[round] : null;
  const ha = refreshDeadline(a, exhibits, hearingExhibits);
  const hb = refreshDeadline(b, exhibits, hearingExhibits);
  const hearing = hold({ ...base, a: ha, b: hb, exhibits: hearingExhibits, judge: briefs ? judge ?? (() => []) : null, stale: new Set(changed) });
  const v = hearing.verdict;
  // Without briefs the court rules on the evidence alone; a 15-minute ruling or an adjournment keeps its own method.
  const method = !briefs && v.method === "full" ? "summary" : v.method;

  // ---- reasons ----
  // The roads as heard: a deadline may have moved at the re-check.
  const winner = v.winner ? (v.winner === "A" ? ha : hb) : null;
  const loser = v.winner === "A" ? hb : v.winner === "B" ? ha : null;
  const fmt = (s: { start: number; end: number } | null) => (s ? `${localDate(s.start, tz)} ${localHHMM(s.start, tz)}-${localHHMM(s.end, tz)}` : "none");
  const factsText = [
    `Winner: ${winner?.name ?? "none (adjourned)"} at ${fmt(v.slot)}${v.short ? " (15 minutes)" : ""}.`,
    `Before the trial: ${a.name} ${v.scores.A.pre.total}, ${b.name} ${v.scores.B.pre.total}. After: ${a.name} ${v.scores.A.total}, ${b.name} ${v.scores.B.total}.`,
    ...[...v.scores.A.facts, ...v.scores.B.facts].map(
      (f) => `Fact issue raised by ${f.road === "A" ? a.name : b.name}, "${({ F1: "tomorrow is the last chance", F2: "the other task can wait", F3: "not done lately" } as const)[f.fact]}": ${f.points > 0 ? "upheld" : "rejected"}. ${f.sentence}`,
    ),
    // Same slot as the page shows: today if the day opened up, otherwise the next fit.
    loser ? (v.alsoToday ? `${loser.name} also fits today: ${fmt(v.alsoToday)}.` : `${loser.name} next fits: ${fmt(v.loserNext)}${v.loserNext && loser.deadline !== null && v.loserNext.end > loser.deadline ? ", after its deadline" : ""}.`) : "",
    v.close ? "The totals were within 5 points, so the shorter task wins." : "",
    ...notices,
  ].join("\n");
  const reasonsAns = v.winner ? await ask<{ sentences: string[] }>("reasons", () => deps.courtAsk(reasonsJob(factsText))) : null;
  const good = reasonsAns && reasonsOk(reasonsAns.sentences, factsText, winner?.name ?? null, loser?.name ?? null);
  const reasons = good
    ? reasonsAns!.sentences
    : [
        `${winner ? `${winner.name} wins` : "Court is adjourned"}.`,
        `Before the trial the scores were ${v.scores.A.pre.total} and ${v.scores.B.pre.total}; after it, ${v.scores.A.total} and ${v.scores.B.total}.`,
        loser ? (v.alsoToday ? `${loser.name} also fits today at ${fmt(v.alsoToday)}.` : v.loserNext ? `${loser.name} next fits at ${fmt(v.loserNext)}.` : `${loser.name}: ${S.noSlot7d}`) : "No task fits today.",
      ];
  if (!good) log("reasons-template", "model reasons missing or added new numbers");

  await deps.save("10-verdict", "verdict", { method, verdict: v, reasons, notices, calls });
  await deps.writePage(
    renderPage({
      caseId: TRIAL,
      trialDate: TRIAL,
      roads: { A: ha, B: hb },
      exhibits: hearingExhibits,
      fetchedAt,
      diaries,
      flags: Object.fromEntries(hearing.flags),
      briefs: briefs ? { A: briefs.a, B: briefs.b } : null,
      objections,
      verdict: { ...v, method },
      reasons,
      starter: v.winner && briefs ? starters[v.winner] : [],
      forkedFrom: "court-main @ road-base",
      roadNames,
      notices,
    }),
  );
  return {
    outcome: "verdict",
    method,
    notices,
    winner: winner?.name ?? null,
    before: [v.scores.A.pre.total, v.scores.B.pre.total],
    after: [v.scores.A.total, v.scores.B.total],
    roadsDeleted,
    calls,
  };
}
