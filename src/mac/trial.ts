// One full trial on Sprites (brief §9, 15: Dec 28 criterion), run from the Mac mini.
// Intake → exhibits → fork two roads → live the day → starter → claims →
// objections → delete roads → judge ×2 → re-check calendar → reasons → page.
// Hard cap 45 minutes; roads are always deleted; at most 18 model calls.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { COURT } from "../court/config.ts";
import { buildExhibits, pick, statementFor } from "../court/exhibits.ts";
import { intakeAdvice } from "../court/scoring.ts";
import { localDate, localHHMM, zoned } from "../court/time.ts";
import { hold, type HearingInput } from "../court/trial.ts";
import type { Brief, DiaryEntry, JudgeRuling, Road, RoadId } from "../court/types.ts";
import type { CalendarEntry } from "../calendar/ical.ts";
import { parseAnswer } from "../model/claude.ts";
import { claimsJob, diaryJob, intakeJob, judgeJob, objectionJob, reasonsJob, starterJob, type Job, type JudgeItem } from "../model/prompts.ts";
import { reasonsOk, toDiary } from "../model/validate.ts";
import { renderPage } from "../ui/render.ts";
import { CHECKPOINT, api, destroyAndConfirm, exec, prepareRoad, roadJob } from "./roads.ts";

const tz = COURT.timeZone;
const TRIAL = process.argv[2] ?? "2026-12-29";
const ATTEMPT = Number(process.argv[3] ?? 1);
const CASE = ATTEMPT > 1 ? `${TRIAL}/attempt-${ATTEMPT}` : TRIAL;
const LIMIT_MS = 45 * 60_000;
const MAX_CALLS = 18;
const started = Date.now();
const root = fileURLToPath(new URL("../../", import.meta.url));
const RUNNER = readFileSync(`${root}scripts/run-job.mjs`, "utf8");
const localDir = `${root}.local/cases/${CASE}`;
mkdirSync(localDir, { recursive: true });

const events: { at: string; step: string; detail?: unknown }[] = [];
const log = (step: string, detail?: unknown) => {
  events.push({ at: new Date().toISOString(), step, detail });
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${step} ${detail === undefined ? "" : JSON.stringify(detail)}`);
};
let calls = 0;

async function save(name: string, kind: string, data: unknown) {
  const r = await exec("court-main", `cd ~/app && node src/night/court-cli.ts save ${CASE} ${name} ${kind}`, JSON.stringify(data));
  writeFileSync(`${localDir}/${name}.json`, JSON.stringify(data, null, 2));
  if (r.code !== 0) throw new Error(`save ${name} failed: ${r.stderr.slice(-200)}`);
}

async function ask<T>(label: string, run: () => Promise<{ code: number; stdout: string; stderr: string }>, check?: (d: T) => unknown): Promise<T | null> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (calls >= MAX_CALLS) {
      log("call-limit", label);
      return null;
    }
    calls++;
    const r = await run();
    const ans = parseAnswer<T>(r.stdout);
    if (ans.ok) {
      try {
        const out = check ? (check(ans.data as T) as T) : (ans.data as T);
        log("model", { label, attempt, calls });
        return out ?? (ans.data as T);
      } catch (e) {
        log("model-bad-shape", { label, attempt, error: String(e).slice(0, 160) });
      }
    } else {
      log("model-failed", { label, attempt, error: ans.error, stderr: r.stderr.slice(-160) });
    }
  }
  return null;
}

const courtAsk = <T>(label: string, job: Job, check?: (d: T) => unknown) =>
  ask<T>(label, () => exec("court-main", "cd ~/app && node src/night/court-cli.ts ask", JSON.stringify(job), 600_000), check);

function roadsFor(exhibits: ReturnType<typeof buildExhibits>): { a: Road; b: Road } {
  const gym = pick(exhibits, "Gym", "2026-12-27");
  const due = pick(exhibits, "Blog post due", "2027-01-02");
  return {
    a: { id: "A", taskId: "gym", name: "Gym", minutes: 100, deadline: null, postponed: 2, pastEvents: [gym.id] },
    b: {
      id: "B",
      taskId: "blog",
      name: "Blog draft",
      minutes: 120,
      deadline: zoned(localDate(due.start, tz), COURT.deadlineMinuteOfDay, tz),
      deadlineExhibit: due.id,
      postponed: 0,
      pastEvents: [],
    },
  };
}

async function readCalendar(): Promise<CalendarEntry[]> {
  const r = await exec("court-main", `cd ~/app && node src/night/court-cli.ts calendar ${TRIAL}`);
  const j = JSON.parse(r.stdout.slice(r.stdout.indexOf("{")));
  if (!j.ok) throw new Error(`calendar: ${j.error}`);
  return j.entries;
}

async function main() {
  const note = "";
  // ---- intake ----
  const fetchedAt = new Date().toISOString();
  const entries = await readCalendar();
  const tmpRoads = { a: { name: "Gym", postponed: 2 } as Road, b: { name: "Blog draft", postponed: 0 } as Road };
  const exhibits = buildExhibits(TRIAL, entries, statementFor(tmpRoads.a, tmpRoads.b));
  const { a, b } = roadsFor(exhibits);
  log("exhibits", exhibits.map((e) => `${e.id} ${e.raw}`));
  const intake = await courtAsk<{ decision: string; selfHarmSignal: boolean }>("intake", intakeJob(a, b, note));
  log("intake", { decision: intake?.decision, advice: intakeAdvice(TRIAL, exhibits, a, b) });
  if (intake?.decision !== "accept") throw new Error(`intake not accepted: ${intake?.decision}`);
  await save("01-case", "case", { caseId: CASE, trialDate: TRIAL, timeZone: tz, roads: { A: a, B: b }, note, stage: "intake" });
  await save("02-exhibits", "exhibit", { fetchedAt, source: "demo-calendar (public)", exhibits });

  // ---- two roads ----
  const roadNames = [`road-a-${TRIAL}-${ATTEMPT}`, `road-b-${TRIAL}-${ATTEMPT}`];
  let diaries: DiaryEntry[] = [];
  let briefs: { a: Brief; b: Brief } | null = null;
  const starters: Record<RoadId, string[]> = { A: [], B: [] };
  const objections: Record<RoadId, { claimId: string; reason: string } | null> = { A: null, B: null };
  try {
    await Promise.all(roadNames.map((n) => prepareRoad(n, log, { "/tmp/run-job.mjs": RUNNER })));
    const sides: [RoadId, string, Road, Road][] = [
      ["A", roadNames[0], a, b],
      ["B", roadNames[1], b, a],
    ];
    const lived = await Promise.all(
      sides.map(([s, n, own, other]) =>
        ask<DiaryEntry[]>(`diary-${s}`, () => roadJob(n, diaryJob(s, TRIAL, own, other, exhibits, note), `diary-${s}`), (d) => toDiary(s, d)),
      ),
    );
    if (lived.some((d) => d === null)) throw new Error("a road did not come back with a diary");
    diaries = lived.flat() as DiaryEntry[];
    await save("03-diaries", "diary", diaries);

    const st = await Promise.all(sides.map(([s, n, own]) => ask<{ lines: string[] }>(`starter-${s}`, () => roadJob(n, starterJob(s, own, exhibits), `starter-${s}`))));
    starters.A = st[0]?.lines ?? [];
    starters.B = st[1]?.lines ?? [];
    await save("04-starters", "starter", starters);

    const cl = await Promise.all(
      sides.map(([s, n, own, other]) =>
        ask<{ facts: { id: string; note: string }[]; imagined: { diary: string; text: string }[] }>(`claims-${s}`, () =>
          roadJob(n, claimsJob(s, own, other, exhibits, diaries, own.pastEvents.length > 0), `claims-${s}`),
        ),
      ),
    );
    if (cl.some((c) => c === null)) throw new Error("a road did not come back with claims");
    const toBrief = (s: RoadId, c: NonNullable<(typeof cl)[number]>): Brief => ({
      road: s,
      facts: c.facts.map((f) => f.id as "F1" | "F2" | "F3"),
      imagined: c.imagined.map((x, i) => ({ id: `${s}-C${i + 1}`, diary: x.diary, text: x.text })),
    });
    briefs = { a: toBrief("A", cl[0]!), b: toBrief("B", cl[1]!) };
    await save("05-claims", "claim", { briefs, notes: { A: cl[0]!.facts, B: cl[1]!.facts } });

    const ob = await Promise.all(
      sides.map(([s, n, own]) => {
        const theirs = (s === "A" ? briefs!.b : briefs!.a).imagined;
        return ask<{ claimId: string; reason: string }>(`objection-${s}`, () => roadJob(n, objectionJob(s, own, theirs, diaries), `objection-${s}`));
      }),
    );
    objections.A = ob[0]?.claimId ? ob[0] : null;
    objections.B = ob[1]?.claimId ? ob[1] : null;
    await save("06-objections", "objection", objections);
  } catch (e) {
    log("roads-error", String(e).slice(0, 300));
  } finally {
    const deleted: Record<string, boolean> = {};
    for (const n of roadNames) deleted[n] = (await api.get(n)) ? await destroyAndConfirm(n, log) : true;
    await save("07-roads", "attempt", { checkpoint: CHECKPOINT, roads: roadNames, deleted, at: new Date().toISOString() });
  }

  // ---- hearing ----
  const objectionFor = (claimId: string) => [objections.A, objections.B].find((o) => o?.claimId === claimId)?.reason ?? null;
  const base: HearingInput = { trialDate: TRIAL, exhibits, a, b, diaries, briefs, judge: null };
  const screen = hold(base);
  const sent = screen.sentToJudge;
  const allClaims = briefs ? [...briefs.a.imagined, ...briefs.b.imagined] : [];
  const rounds: Record<1 | 2, JudgeRuling[]> = { 1: [], 2: [] };
  let judgeOk = sent.length === 0;
  if (sent.length > 0) {
    judgeOk = true;
    for (const round of [1, 2] as const) {
      const order = round === 1 ? sent : [...sent].reverse();
      const items: JudgeItem[] = order.map((id, i) => {
        const c = allClaims.find((x) => x.id === id)!;
        const d = diaries.find((x) => x.id === c.diary)!;
        return { key: `K${i + 1}`, claim: c.text, entry: d.text, madeUp: d.assumption, objection: objectionFor(id) };
      });
      const ans = await courtAsk<{ rulings: { key: string; notInEntry: string[]; accepted: boolean; quote: string; reason: string }[] }>(`judge-${round}`, judgeJob(items));
      if (!ans) {
        judgeOk = false;
        break;
      }
      rounds[round] = ans.rulings
        // The judge's own test: accepted only when nothing outside the entry was found.
        .map((r) => ({ claimId: order[Number(r.key.slice(1)) - 1], accepted: r.accepted && r.notInEntry.length === 0, quote: r.quote, reason: r.reason }))
        .filter((r) => r.claimId);
    }
  }
  await save("08-rulings", "ruling", { sent, rounds, judgeOk });

  // ---- morning re-check (run right away for the demo) ----
  const again = buildExhibits(TRIAL, await readCalendar(), statementFor(a, b));
  const key = (e: any) => `${e.id}|${e.raw}|${e.start}|${e.end}|${e.allDay}|${e.busy}|${e.status}`;
  const changed = exhibits.filter((e) => !again.some((x) => key(x) === key(e))).map((e) => e.id);
  await save("09-recheck", "recheck", { at: new Date().toISOString(), changed });
  if (changed.length) log("recheck-changed", changed);

  const hearing = hold({ ...base, judge: judgeOk && sent.length ? (_ids, round) => rounds[round] : null, stale: new Set(changed) });
  const v = hearing.verdict;
  const method = !briefs ? "summary" : v.method;

  // ---- reasons ----
  const winner = v.winner ? (v.winner === "A" ? a : b) : null;
  const loser = v.winner === "A" ? b : v.winner === "B" ? a : null;
  const fmt = (s: { start: number; end: number } | null) => (s ? `${localDate(s.start, tz)} ${localHHMM(s.start, tz)}-${localHHMM(s.end, tz)}` : "none");
  const factsText = [
    `Winner: ${winner?.name ?? "none (adjourned)"} at ${fmt(v.slot)}${v.short ? " (15 minutes)" : ""}.`,
    `Before the trial: ${a.name} ${v.scores.A.pre.total}, ${b.name} ${v.scores.B.pre.total}. After: ${a.name} ${v.scores.A.total}, ${b.name} ${v.scores.B.total}.`,
    ...[...v.scores.A.facts, ...v.scores.B.facts].map(
      (f) => `Fact issue raised by ${f.road === "A" ? a.name : b.name}, "${({ F1: "tomorrow is the last chance", F2: "the other task can wait", F3: "not done lately" } as const)[f.fact]}": ${f.points > 0 ? "upheld" : "rejected"}. ${f.sentence}`,
    ),
    loser ? `${loser.name} next fits: ${fmt(v.loserNext)}.` : "",
    v.close ? "The totals were within 5 points, so the shorter task wins." : "",
  ].join("\n");
  const reasonsAns = v.winner ? await courtAsk<{ sentences: string[] }>("reasons", reasonsJob(factsText)) : null;
  const reasons =
    reasonsAns && reasonsOk(reasonsAns.sentences, factsText)
      ? reasonsAns.sentences
      : [
          `${winner ? `${winner.name} wins` : "Court is adjourned"}.`,
          `Before the trial the scores were ${v.scores.A.pre.total} and ${v.scores.B.pre.total}; after it, ${v.scores.A.total} and ${v.scores.B.total}.`,
          loser ? `${loser.name} next fits at ${fmt(v.loserNext)}.` : "No task fits today.",
        ];
  if (!(reasonsAns && reasonsOk(reasonsAns.sentences, factsText))) log("reasons-template", "model reasons missing or added new numbers");

  await save("10-verdict", "verdict", { method, verdict: v, reasons, calls, minutes: Math.round((Date.now() - started) / 60000) });

  const html = renderPage({
    caseId: CASE,
    trialDate: TRIAL,
    roads: { A: a, B: b },
    exhibits,
    fetchedAt,
    diaries,
    flags: Object.fromEntries(hearing.flags),
    briefs: briefs ? { A: briefs.a, B: briefs.b } : null,
    objections,
    verdict: { ...v, method },
    reasons,
    starter: v.winner ? starters[v.winner] : [],
    forkedFrom: `court-main @ ${CHECKPOINT}`,
    roadNames,
  });
  writeFileSync(`${localDir}/verdict.html`, html);
  await exec("court-main", `mkdir -p ~/data/cases/${CASE} && cat > ~/data/cases/${CASE}/verdict.html`, html);
  writeFileSync(`${localDir}/run-log.json`, JSON.stringify(events, null, 2));
  log("done", {
    winner: winner?.name,
    slot: fmt(v.slot),
    before: [v.scores.A.pre.total, v.scores.B.pre.total],
    after: [v.scores.A.total, v.scores.B.total],
    changedBy: v.changedBy,
    loserNext: fmt(v.loserNext),
    calls,
    minutes: Math.round((Date.now() - started) / 60000),
    roadsLeft: await api.listNames("road-"),
  });
}

const deadline = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("45-minute limit")), LIMIT_MS));
Promise.race([main(), deadline])
  .catch(async (e) => {
    log("error", String(e).slice(0, 400));
    for (const n of await api.listNames("road-")) await destroyAndConfirm(n, log);
  })
  .finally(() => {
    writeFileSync(`${localDir}/run-log.json`, JSON.stringify(events, null, 2));
    process.exit(0);
  });
