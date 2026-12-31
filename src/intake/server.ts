// Evening intake screen (brief §3). Runs on court-main as a PRIVATE service
// (Sprites URL auth: only signed-in org admins reach it). Listens on 127.0.0.1.
// One model call per filing: the §5 screening ("접수 확인"). Cases it can't hear are not saved;
// a hint of danger gets a plain safety message and nothing is stored.
//   node src/intake/server.ts [port]

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { COURT } from "../court/config.ts";
import { buildExhibits } from "../court/exhibits.ts";
import { intakeAdvice } from "../court/scoring.ts";
import { addDays, localDate, localHHMM, zoned } from "../court/time.ts";
import { fetchIcs } from "../calendar/gateway.ts";
import { readIcs, type CalendarEntry } from "../calendar/ical.ts";
import { window } from "../court/exhibits.ts";
import { isDate, resolveRoads, validateCase, type CaseInput, type RoadInput } from "../night/pipeline.ts";
import { intakeJob } from "../model/prompts.ts";
import { parseAnswer } from "../model/claude.ts";
import type { Exhibit, Road } from "../court/types.ts";
import { KNIT_BOTTOM, KNIT_TOP, THEME_CSS } from "../ui/theme.ts";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { withJobFile } from "../model/jobfile.ts";

const tz = COURT.timeZone;
const REFUSE = "This app only picks between ordinary tasks you can do alone tomorrow, so this case was not filed.";
const SAFETY = "It sounds like things may be hard right now. Are you safe? Please reach out to someone close to you, or call your local emergency number. Nothing was saved.";
const PORT = Number(process.argv[2] ?? 8081);
const DATA = process.env.YVY_DATA ?? join(homedir(), "data");

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const caseDir = (d: string) => join(DATA, "cases", d);
const intakePath = (d: string) => join(caseDir(d), "intake.json");
// Locked once a night run has started from the filed case (marker written by the run),
// not by records of earlier manual runs for the same date.
const started = (d: string) => existsSync(join(caseDir(d), "intake-locked.json"));

export type CalendarLoader = (trialDate: string) => Promise<CalendarEntry[]>;
export type Screener = (c: CaseInput, a: Road, b: Road) => Promise<{ decision: string; selfHarmSignal: boolean } | null>;

export const liveScreen: Screener = async (c, a, b) => {
  const token = readFileSync(join(homedir(), ".yvy-secrets", "claude_token"), "utf8");
  return withJobFile(JSON.stringify(intakeJob(a, b, c.note)), (path) => {
    for (let i = 0; i < 2; i++) {
      const r = spawnSync("node", [join(homedir(), "app", "scripts", "run-job.mjs"), path], { input: token, encoding: "utf8", timeout: 180_000 });
      const ans = parseAnswer<{ decision: string; selfHarmSignal: boolean }>(r.stdout ?? "");
      if (ans.ok && ans.data && ["accept", "reject", "unclear"].includes(ans.data.decision) && typeof ans.data.selfHarmSignal === "boolean") return ans.data;
    }
    return null;
  }, "intake-");
};
const liveCalendar: CalendarLoader = async (d) => {
  const got = await fetchIcs();
  if (!got.ok) throw new Error(got.error);
  const { from, to } = window(d);
  return readIcs(got.text, from, to);
};

function tomorrow(): string {
  return addDays(localDate(Date.now(), tz), 1);
}

function eventLabel(e: CalendarEntry) {
  return `${e.raw} · ${localDate(e.start, tz)} ${e.allDay ? "all day" : localHHMM(e.start, tz)}`;
}
const eventValue = (e: CalendarEntry) => `${localDate(e.start, tz)}|${e.raw}`;

function roadFields(side: "A" | "B", r: RoadInput | undefined, future: CalendarEntry[], past: CalendarEntry[]) {
  const dk = r?.deadline.kind ?? "none";
  const dEvent = r?.deadline.kind === "event" ? `${r.deadline.date}|${r.deadline.raw}` : "";
  const dDate = r?.deadline.kind === "date" ? r.deadline.date : "";
  const picked = new Set((r?.pastEvents ?? []).map((p) => `${p.date}|${p.raw}`));
  return `<fieldset><legend>Road ${side}</legend>
<label>Task <input name="${side}.name" maxlength="60" required value="${esc(r?.name)}"></label>
<label>Minutes, travel included (15–180) <input name="${side}.minutes" type="number" min="15" max="180" required value="${esc(r?.minutes ?? 60)}"></label>
<label>Deadline <select name="${side}.deadlineKind">
  <option value="none"${dk === "none" ? " selected" : ""}>No deadline</option>
  <option value="event"${dk === "event" ? " selected" : ""}>A calendar event (below)</option>
  <option value="date"${dk === "date" ? " selected" : ""}>A date (22:30 that day)</option></select></label>
<label>Deadline event <select name="${side}.deadlineEvent"><option value="">—</option>${future.map((e) => `<option value="${esc(eventValue(e))}"${eventValue(e) === dEvent ? " selected" : ""}>${esc(eventLabel(e))}</option>`).join("")}</select></label>
<label>Deadline date <input name="${side}.deadlineDate" type="date" value="${esc(dDate)}"></label>
<label>Times postponed <select name="${side}.postponed">${[0, 1, 2, 3].map((n) => `<option value="${n}"${(r?.postponed ?? 0) === n ? " selected" : ""}>${n === 3 ? "3 or more" : n}</option>`).join("")}</select></label>
<div>Past events of this task (last 14 days, optional; the court will not guess from titles):
${past.map((e) => `<label class="chk"><input type="checkbox" name="${side}.past" value="${esc(eventValue(e))}"${picked.has(eventValue(e)) ? " checked" : ""}> ${esc(eventLabel(e))}</label>`).join("") || "<em>none on the calendar</em>"}</div>
</fieldset>`;
}

function page(body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>You v. You · intake</title>
<style>${THEME_CSS}
fieldset{border:2px solid var(--ink);background:#fff;margin:12px 0;padding:10px}legend{font-weight:bold;padding:0 6px}
label{display:block;margin:8px 0}label.chk{margin:4px 0}input,select,textarea{max-width:100%;padding:4px}
input[type=number]{width:6em}</style></head><body>${KNIT_TOP}<main><div class="top"><b>You v. You</b><span>File tonight's case</span></div>${body}
<footer>Owner-only page (private Sprite URL). Demo calendar (public, fictional events).</footer></main>${KNIT_BOTTOM}</body></html>`;
}

async function form(trialDate: string, load: CalendarLoader, message = ""): Promise<string> {
  let entries: CalendarEntry[] = [];
  let calErr = "";
  try {
    entries = await load(trialDate);
  } catch (e) {
    calErr = String(e).slice(0, 120);
  }
  const dayStart = zoned(trialDate, 0, tz);
  const future = entries.filter((e) => e.end > dayStart);
  const past = entries.filter((e) => e.end <= dayStart);
  const existing: CaseInput | null = existsSync(intakePath(trialDate)) ? JSON.parse(readFileSync(intakePath(trialDate), "utf8")) : null;
  if (started(trialDate)) {
    return page(`<p class="notice">The night run for ${esc(trialDate)} has started. This case can no longer be edited.</p>`);
  }
  return page(`${message}${calErr ? `<p class="notice">Calendar could not be read: ${esc(calErr)}</p>` : ""}
${existing ? `<p class="notice">A case for ${esc(trialDate)} is already filed. You are editing it.</p>` : ""}
<form method="post" action="/case">
<label>Trial day <input name="trialDate" type="date" required value="${esc(trialDate)}"></label>
${roadFields("A", existing?.roads.A, future, past)}
${roadFields("B", existing?.roads.B, future, past)}
<label>One line for the whole case (optional, 200 chars)<br><textarea name="note" maxlength="200" rows="2" cols="60">${esc(existing?.note)}</textarea></label>
<button type="submit">${existing ? "Save changes" : "File the case"}</button></form>`);
}

function splitValue(v: string): [string, string] {
  const i = v.indexOf("|");
  return i < 0 ? [v, ""] : [v.slice(0, i), v.slice(i + 1)];
}

/** Two calendar entries with the same title on the same day can't be told apart once saved. */
function ambiguousPicks(c: CaseInput, exhibits: Exhibit[]): string[] {
  const count = (raw: string, date: string) =>
    exhibits.filter((e) => e.kind === "calendar" && e.raw === raw && localDate(e.start, tz) === date).length;
  const picks = (["A", "B"] as const).flatMap((s) => {
    const r = c.roads[s];
    return [...(r.deadline.kind === "event" ? [{ raw: r.deadline.raw, date: r.deadline.date }] : []), ...r.pastEvents];
  });
  return [...new Set(picks.filter((p) => count(p.raw, p.date) > 1).map((p) => `two events named "${p.raw}" on ${p.date}; rename one in the calendar`))];
}

function parseForm(body: string): CaseInput {
  const p = new URLSearchParams(body);
  const road = (s: "A" | "B"): RoadInput => {
    const kind = p.get(`${s}.deadlineKind`);
    // "date|title": a title may itself contain "|", so split at the first one only.
    const [evDate, evRaw] = splitValue(p.get(`${s}.deadlineEvent`) ?? "");
    return {
      name: (p.get(`${s}.name`) ?? "").trim().slice(0, 60),
      minutes: Number(p.get(`${s}.minutes`)),
      // A chosen kind with no value is kept, so validation says so instead of dropping the deadline.
      deadline:
        kind === "event"
          ? { kind: "event", date: evDate, raw: evRaw }
          : kind === "date"
            ? { kind: "date", date: p.get(`${s}.deadlineDate`) ?? "" }
            : { kind: "none" },
      postponed: Number(p.get(`${s}.postponed`)),
      pastEvents: p.getAll(`${s}.past`).map((v) => {
        const [date, raw] = splitValue(v);
        return { date, raw };
      }),
    };
  };
  return { trialDate: p.get("trialDate") ?? "", note: (p.get("note") ?? "").slice(0, 200), roads: { A: road("A"), B: road("B") } };
}

export async function handle(req: IncomingMessage, res: ServerResponse, load: CalendarLoader = liveCalendar, screen: Screener = liveScreen): Promise<void> {
  const url = new URL(req.url ?? "/", "http://local");
  const send = (code: number, html: string) => {
    res.writeHead(code, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(html);
  };
  if (req.method === "GET" && url.pathname === "/") {
    const d = url.searchParams.get("date");
    return send(200, await form(isDate(d) ? d : tomorrow(), load));
  }
  if (req.method === "POST" && url.pathname === "/case") {
    // The form posts from this page only; a browser marks posts from other sites as cross-site.
    const site = req.headers["sec-fetch-site"];
    if (site && site !== "same-origin" && site !== "none") return send(403, page("Not allowed."));
    let body = "";
    req.setEncoding("utf8"); // a multi-byte character split across chunks stays whole
    for await (const c of req) {
      body += c;
      if (body.length > 20_000) return send(413, page("Too large."));
    }
    const c = parseForm(body);
    const errs = validateCase(c);
    if (errs.length) return send(400, await form(isDate(c.trialDate) ? c.trialDate : tomorrow(), load, `<p class="notice">Not saved: ${esc(errs.join("; "))}</p>`));
    if (started(c.trialDate)) return send(409, await form(c.trialDate, load));
    // Check the picks against the calendar now and give the early advice (§3).
    let advice = "";
    let roads: { a: Road; b: Road };
    try {
      const entries = await load(c.trialDate);
      const exhibits = buildExhibits(c.trialDate, entries, "");
      const twice = ambiguousPicks(c, exhibits);
      if (twice.length) throw new Error(twice.join("; "));
      roads = resolveRoads(c, exhibits);
      const adv = intakeAdvice(c.trialDate, exhibits, roads.a, roads.b);
      advice =
        adv === "both-fit"
          ? "Both fit tomorrow. You can do both — the trial will still run if you keep this case."
          : adv === "neither-fits"
            ? "Neither fits in full tomorrow. The court will look for a 15-minute version."
            : "Only one of them fits tomorrow evening. The trial will decide.";
    } catch (e) {
      return send(400, await form(c.trialDate, load, `<p class="notice">Not saved: ${esc(String(e).slice(0, 160))}</p>`));
    }
    // §5: one model check. Nothing is stored unless it says "accept".
    const verdict = await screen(c, roads.a, roads.b);
    if (verdict?.selfHarmSignal) return send(200, page(`<p class="notice">${esc(SAFETY)}</p>`));
    if (verdict?.decision !== "accept") {
      return send(200, page(`<p class="notice">${esc(verdict ? REFUSE : "The case could not be checked right now. Nothing was saved; please try again.")}</p>`));
    }
    // The night run may have started while the check was running.
    if (started(c.trialDate)) return send(409, await form(c.trialDate, load));
    c.screened = { decision: "accept", at: new Date().toISOString() };
    mkdirSync(caseDir(c.trialDate), { recursive: true });
    const tmp = `${intakePath(c.trialDate)}.${randomUUID()}.tmp`;
    writeFileSync(tmp, JSON.stringify(c, null, 2));
    renameSync(tmp, intakePath(c.trialDate));
    return send(200, await form(c.trialDate, load, `<p class="notice">Saved for ${esc(c.trialDate)}. ${esc(advice)}</p>`));
  }
  send(404, page("Not found."));
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  createServer((req, res) => {
    handle(req, res).catch((e) => {
      res.writeHead(500, { "content-type": "text/plain" });
      res.end("error");
      console.error(String(e).slice(0, 200));
    });
  }).listen(PORT, "127.0.0.1", () => console.log(`intake on 127.0.0.1:${PORT}`));
}
