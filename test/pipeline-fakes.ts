// Fake model answers and fake Sprites for pipeline tests.
import type { Deps, RunOut } from "../src/night/pipeline.ts";
import type { Job } from "../src/model/prompts.ts";
import type { CalendarEntry } from "../src/calendar/ical.ts";

const ok = (data: unknown): RunOut => ({ code: 0, stdout: JSON.stringify({ type: "result", is_error: false, structured_output: data }), stderr: "" });
const fail: RunOut = { code: 1, stdout: JSON.stringify({ type: "result", is_error: true, subtype: "error_during_execution" }), stderr: "boom" };

const DIARY: Record<string, any> = {
  A: { moments: [
    { time: "20:15", text: "Right after dinner, off to the gym.", exhibits: ["E2"], assumption: "energy to move right away" },
    { time: "21:55", text: "Body feels great, but the draft file stayed closed.", exhibits: ["E2"], assumption: "no energy left to write" },
    { time: "22:20", text: "Next to the trip bag, thinking about the unwritten post.", exhibits: ["E5", "E6"], assumption: "thinking about it" },
  ] },
  B: { moments: [
    { time: "20:15", text: "Back home, sitting at the desk.", exhibits: ["E2"], assumption: "sat down right away" },
    { time: "21:10", text: "After a full workday, stuck at the second paragraph.", exhibits: ["E1", "E2"], assumption: "tired, so stuck" },
    { time: "22:15", text: "A rough but finished draft exists.", exhibits: ["E6"], assumption: "finished in time" },
  ] },
};

export function fakeModel(job: Job): RunOut {
  const side = /road A\b|road A\./.test(job.system) || /road A /.test(job.system) ? "A" : "B";
  if (job.system.includes("screen requests")) return ok({ decision: "accept", selfHarmSignal: false });
  if (job.system.includes("lives through")) return ok(DIARY[side]);
  if (job.system.includes("first ten minutes")) return ok({ lines: ["Open the file.", "Write one line.", "Stop at ten minutes."] });
  if (job.prompt.startsWith("Build your case"))
    return ok(side === "A"
      ? { facts: [{ id: "F3", note: "" }], imagined: [{ diary: "B-D2", text: "B-D2 shows writing stuck after work, so it may stall that evening." }] }
      : { facts: [{ id: "F1", note: "" }, { id: "F2", note: "" }], imagined: [{ diary: "A-D3", text: "A-D3 shows the unwritten post on the owner's mind, so it may linger." }] });
  if (job.system.includes("may object")) return ok({ claimId: "", reason: "" });
  if (job.system.includes("judge of imagined claims")) {
    const keys = [...job.prompt.matchAll(/^(K\d+)\nClaim: .*\nEntry: (.*)$/gm)];
    return ok({ rulings: keys.map((k) => ({ key: k[1], notInEntry: [], accepted: true, quote: k[2].slice(0, 12), reason: "ok" })) });
  }
  if (job.system.includes("three-sentence")) return ok({ sentences: ["Blog draft wins tonight.", "The deadline leaves no other evening.", "The gym can wait."] });
  throw new Error("unknown job");
}

export function makeDeps(entries: CalendarEntry[], over: Partial<Deps> & { failRoad?: string; failJudge?: boolean; failCalendar?: boolean; morning?: CalendarEntry[] } = {}) {
  const rec = { prepared: [] as string[], destroyed: [] as string[], sleeps: [] as number[], pages: [] as string[], saved: [] as string[], calendarReads: 0 };
  const deps: Deps = {
    async readCalendar() {
      rec.calendarReads++;
      if (over.failCalendar) throw new Error("gateway answered 502");
      return rec.calendarReads > 1 && over.morning ? over.morning : entries;
    },
    async courtAsk(job) {
      if (over.failJudge && job.system.includes("judge of imagined claims")) return fail;
      return fakeModel(job);
    },
    async prepareRoad(n) {
      rec.prepared.push(n);
    },
    async roadJob(n, job) {
      if (over.failRoad && n.startsWith(over.failRoad)) return fail;
      return fakeModel(job);
    },
    async destroyRoad(n) {
      rec.destroyed.push(n);
      return true;
    },
    async save(name) {
      rec.saved.push(name);
    },
    async writePage(html) {
      rec.pages.push(html);
    },
    async sleep(ms) {
      rec.sleeps.push(ms);
    },
    log() {},
    ...over,
  };
  return { deps, rec };
}

