// Static verdict page (brief §3 morning, §8). Every inserted string is escaped.

import { COURT } from "../court/config.ts";
import { localDate, localHHMM } from "../court/time.ts";
import type { Verdict } from "../court/scoring.ts";
import type { Brief, DiaryEntry, DiaryFlag, Exhibit, Road, Slot } from "../court/types.ts";
import { S } from "./strings.ts";

const tz = COURT.timeZone;

export interface PageData {
  caseId: string;
  trialDate: string;
  roads: { A: Road; B: Road };
  exhibits: Exhibit[];
  fetchedAt: string;
  diaries: DiaryEntry[];
  flags: Record<string, DiaryFlag[]>;
  briefs: { A: Brief; B: Brief } | null;
  objections: { A: { claimId: string; reason: string } | null; B: { claimId: string; reason: string } | null };
  verdict: Verdict;
  reasons: string[];
  starter: string[];
  forkedFrom: string;
  roadNames: string[];
  notices?: string[];
}

const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const t = (n: number) => localHHMM(n, tz);
const slot = (s: Slot | null) => (s ? `${localDate(s.start, tz)} ${t(s.start)}–${t(s.end)}` : S.noSlot7d);

function exhibitCard(e: Exhibit, fetchedAt: string): string {
  if (e.kind === "statement") {
    return `<div class="card said" id="${esc(e.id)}"><span class="tag">${S.youSaid}</span><b>${esc(e.id)}</b> <span class="hand">${esc(e.raw)}</span></div>`;
  }
  const when = e.allDay ? `${localDate(e.start, tz)} all day` : `${localDate(e.start, tz)} ${t(e.start)}–${localDate(e.end, tz) === localDate(e.start, tz) ? "" : localDate(e.end, tz) + " "}${t(e.end)}`;
  return `<div class="card real" id="${esc(e.id)}"><span class="tag">${S.real}</span><b>${esc(e.id)}</b> ${esc(e.raw)} <small>${esc(when)}${e.busy ? "" : " · free"}${e.status === "cancelled" ? " · cancelled" : ""} · ${S.source}: ${S.demoCal} · ${S.fetched} ${esc(fetchedAt)}</small></div>`;
}

const ref = (id: string) => `<a href="#${esc(id)}">${esc(id)}</a>`;

function diaryCard(d: DiaryEntry, flags: DiaryFlag[]): string {
  return `<div class="card dream" id="${esc(d.id)}"><span class="tag">${S.imagined}</span><b>${esc(d.id)}</b> <i>${esc(d.time)} — ${esc(d.text)}</i>
  <small>${S.leansOn}: ${d.exhibits.map(ref).join(", ") || "—"} · ${S.madeUp}: <i>${esc(d.assumption)}</i> · checks: ${esc(flags.join(", "))}</small></div>`;
}

export function renderPage(p: PageData): string {
  const v = p.verdict;
  const winner = v.winner ? p.roads[v.winner] : null;
  const loser = v.winner === "A" ? p.roads.B : v.winner === "B" ? p.roads.A : null;
  const row = (label: string, a: number, b: number) => `<tr><td>${label}</td><td>${a}</td><td>${b}</td></tr>`;
  const sa = v.scores.A;
  const sb = v.scores.B;
  // Every failure notice shows above the fold; a failed step must never look like a full trial.
  const notes = [...new Set([...(p.notices ?? []), ...(v.method === "summary" ? [S.summary] : []), ...(v.method === "short" ? [S.short] : []), ...(v.close ? [S.close] : [])])];
  const notice = notes.map(esc).join("<br>");

  const claimRows = (["A", "B"] as const)
    .flatMap((side) => {
      const sc = v.scores[side];
      const facts = sc.facts.map(
        (f) =>
          `<li class="${f.points > 0 ? "ok" : "no"}">${side} · ${f.fact} ${esc(S.factNames[f.fact])} — <b>${f.points > 0 ? S.accepted : S.rejected}</b>. ${esc(f.sentence)} <span class="pts">${f.points} ${S.points}</span></li>`,
      );
      const brief = p.briefs?.[side];
      const imag = sc.imagined.map((r) => {
        const c = brief?.imagined.find((x) => x.id === r.claimId);
        return `<li class="dreamline ${r.points > 0 ? "ok" : "no"}"><span class="tag">${S.imagined}</span> ${side} · <i>${esc(c?.text ?? "")}</i> (${c ? ref(c.diary) : ""}) — <b>${r.points > 0 ? S.accepted : S.rejected}</b>. ${esc(r.reason)} <span class="pts">${r.points} ${S.points}</span></li>`;
      });
      return [...facts, ...imag];
    })
    .join("\n");

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${S.title} — ${esc(p.trialDate)}</title>
<style>
:root{--ink:#1d1d1f;--paper:#fffdf7;--red:#b3122e;--green:#1f6b3a;--muted:#5b5b60}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 Georgia,serif;color:var(--ink);background:var(--paper)}
.sweater{height:18px;background:repeating-linear-gradient(45deg,var(--red) 0 9px,#fff 9px 18px),var(--red)}
.sweater.g{background:repeating-linear-gradient(-45deg,var(--green) 0 9px,#fff 9px 18px)}
main{max-width:760px;margin:0 auto;padding:16px}
h1{margin:.2em 0 0}h1 small{display:block;font-size:.5em;color:var(--muted)}
.verdict{border:4px double var(--ink);padding:16px;margin:16px 0;background:#fff}
.verdict .do{font-size:1.6em;font-weight:bold}.notice{color:var(--red)}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:4px 6px;text-align:left}
.card{border:2px solid var(--ink);padding:8px 10px;margin:8px 0;background:#fff}
.card small{display:block;color:var(--muted)}
.tag{display:inline-block;font:bold 11px/1 monospace;letter-spacing:.08em;border:1.5px solid currentColor;padding:2px 5px;margin-right:6px}
.real{border-style:solid}.real .tag{color:var(--green)}
.said{border-style:solid;background:#fff8d6}.hand{font-family:"Comic Sans MS","Bradley Hand",cursive}
.dream,.dreamline{border:2px dashed var(--muted);background:rgba(230,236,255,.55)}.dream i,.dreamline i{font-style:italic}
.dreamline{padding:6px 8px;margin:6px 0;list-style:none}
li.no{text-decoration:line-through;text-decoration-thickness:1px;color:var(--muted)}li.no b,li.no .pts{text-decoration:none}
ul{padding-left:0}li{list-style:none;margin:6px 0}.pts{float:right;font-family:monospace}
details{margin:16px 0}summary{cursor:pointer;font-weight:bold}
footer{margin:24px 0;color:var(--muted);font-size:.9em}
.starter{white-space:pre-wrap;font-family:ui-monospace,monospace;font-size:.9em;border:2px solid var(--ink);padding:10px;background:#fff}
</style></head><body>
<div class="sweater"></div><div class="sweater g"></div>
<main>
<h1>${S.title}<small>${S.subtitle}</small></h1>
<section class="verdict">
  <div>${S.verdictHeading} · ${esc(p.trialDate)}</div>
  ${winner ? `<div class="do">${S.doThis}: ${esc(winner.name)}${v.short ? " (15 min)" : ""}</div><div class="do">${esc(slot(v.slot))}</div>` : `<div class="do">${S.adjourned}</div>`}
  ${notice ? `<p class="notice">${notice}</p>` : ""}
  <p>${S.before}: ${esc(p.roads.A.name)} ${sa.pre.total} · ${esc(p.roads.B.name)} ${sb.pre.total} → ${S.after}: ${esc(p.roads.A.name)} ${sa.total} · ${esc(p.roads.B.name)} ${sb.total}<br>
  ${S.changedBy}: ${v.changedBy.length ? v.changedBy.map((f) => `${f} ${S.factNames[f]}`).join(", ") : S.nothingChanged}</p>
  <h3>${S.reasons}</h3><p>${p.reasons.map(esc).join(" ")}</p>
  ${loser ? `<p><b>${S.otherWhen} (${esc(loser.name)}):</b> ${esc(v.alsoToday ? `${S.bothToday} ${slot(v.alsoToday)}` : slot(v.loserNext))}</p>` : ""}
  ${p.starter.length ? `<h3>${S.starter}</h3><div class="starter">${p.starter.map(esc).join("\n")}</div>` : ""}
</section>
<table><tr><th></th><th>A · ${esc(p.roads.A.name)}</th><th>B · ${esc(p.roads.B.name)}</th></tr>
${row(S.rows.room, sa.pre.room, sb.pre.room)}${row(S.rows.waitLoss, sa.pre.waitLoss, sb.pre.waitLoss)}${row(S.rows.postponed, sa.pre.postponed, sb.pre.postponed)}
${row(S.rows.facts, sa.factPoints, sb.factPoints)}${row(S.rows.imagined, sa.imaginedPoints, sb.imaginedPoints)}${row("<b>" + S.rows.total + "</b>", sa.total, sb.total)}</table>
<details><summary>${S.expand}</summary>
<h3>${S.claims}</h3><ul>${claimRows}</ul>
<h3>${S.diaries}</h3>${p.diaries.map((d) => diaryCard(d, p.flags[d.id] ?? [])).join("\n")}
<h3>${S.exhibits}</h3>${p.exhibits.map((e) => exhibitCard(e, p.fetchedAt)).join("\n")}
<p><small>${S.forks} <code>${esc(p.forkedFrom)}</code>: ${p.roadNames.map((n) => `<code>${esc(n)}</code>`).join(" · ")}. ${S.orchestration}</small></p>
</details>
<footer>${S.footer}</footer>
</main><div class="sweater g"></div><div class="sweater"></div>
</body></html>`;
}

/** The page when the court could not sit at all (e.g. the calendar could not be read). */
export function renderAdjourned(trialDate: string, reason: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${S.title} — ${esc(trialDate)}</title>
<style>body{margin:0;font:16px/1.5 Georgia,serif;background:#fffdf7;color:#1d1d1f}main{max-width:760px;margin:0 auto;padding:16px}
.verdict{border:4px double #1d1d1f;padding:16px;margin:16px 0;background:#fff}.do{font-size:1.6em;font-weight:bold}footer{color:#5b5b60}</style></head>
<body><main><h1>${S.title}</h1><section class="verdict"><div>${S.verdictHeading} · ${esc(trialDate)}</div>
<div class="do">${esc(reason)}</div><p>No task was chosen. Nothing imagined was used.</p></section><footer>${S.footer}</footer></main></body></html>`;
}
