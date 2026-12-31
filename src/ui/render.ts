// Static verdict page (brief §3 morning, §8). Every inserted string is escaped.
// First screen (390px phone, no scrolling): the one task, its start and end,
// and the before/after scores side by side. Fact ids (F1…) appear only in the case file.

import { COURT } from "../court/config.ts";
import { localDate, localHHMM } from "../court/time.ts";
import type { Verdict } from "../court/scoring.ts";
import type { Brief, DiaryEntry, DiaryFlag, Exhibit, Road, Slot } from "../court/types.ts";
import { dayLabel, withDayLabels } from "./dates.ts";
import { S } from "./strings.ts";
import { KNIT_BOTTOM, KNIT_TOP, THEME_CSS } from "./theme.ts";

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
const day = (n: number) => dayLabel(localDate(n, tz));
const slot = (s: Slot | null) => (s ? `${day(s.start)}, ${t(s.start)}–${t(s.end)}` : S.noSlot7d);
const ref = (id: string) => `<a href="#${esc(id)}">${esc(id)}</a>`;

function exhibitCard(e: Exhibit, fetchedAt: string): string {
  if (e.kind === "statement") {
    return `<div class="card said" id="${esc(e.id)}"><span class="tag">${S.youSaid}</span><b>${esc(e.id)}</b> <span class="hand">${esc(e.raw)}</span></div>`;
  }
  const when = e.allDay
    ? `${day(e.start)}, all day`
    : `${day(e.start)}, ${t(e.start)}–${localDate(e.end, tz) === localDate(e.start, tz) ? "" : day(e.end) + ", "}${t(e.end)}`;
  return `<div class="card real" id="${esc(e.id)}"><span class="tag">${S.real}</span><b>${esc(e.id)}</b> ${esc(e.raw)}<small>${esc(when)}${e.busy ? "" : " · free"}${e.status === "cancelled" ? " · cancelled" : ""} · ${S.demoCal} · ${S.fetched} ${esc(dayLabel(fetchedAt.slice(0, 10)))}, ${esc(fetchedAt.slice(11, 16))} UTC</small></div>`;
}

function diaryCard(d: DiaryEntry, flags: DiaryFlag[]): string {
  return `<div class="card dream" id="${esc(d.id)}"><span class="tag">${S.imagined}</span><b>${esc(d.id)}</b> ${esc(d.time)} — ${esc(d.text)}
  <small>${S.leansOn}: ${d.exhibits.map(ref).join(", ") || "—"} · ${S.madeUp}: ${esc(d.assumption)} · checks: ${esc(flags.join(", "))}</small></div>`;
}

const CSS = `${THEME_CSS}
.first{min-height:0}
.label{font-size:.8em;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.task{font-size:2.1em;font-weight:bold;line-height:1.1;margin:2px 0 4px}
.when{font-size:1.9em;font-weight:bold;font-variant-numeric:tabular-nums}
.when small{display:block;font-size:.45em;font-weight:normal;color:var(--muted)}
.verdict{border:4px double var(--ink);background:#fff;padding:12px 14px;margin:6px 0 10px}
.board{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0 6px}
.side{border:2px solid var(--ink);background:#fff;padding:8px;text-align:center}
.side.win{border-width:4px;border-color:var(--green)}
.side .name{font-weight:bold;font-size:1.05em}
.side .nums{font-variant-numeric:tabular-nums;margin-top:2px}
.side .before{font-size:1.1em;color:var(--muted)}
.side .after{font-size:2.4em;font-weight:bold;line-height:1}
.side .win-mark{font:bold 11px/1 ui-monospace,monospace;letter-spacing:.1em;color:var(--green)}
.changed{font-size:.95em}
h3{margin:18px 0 6px;font-size:1.1em}
.reasons{list-style:none;margin:0;padding:0;counter-reset:r}
.reasons li{counter-increment:r;position:relative;padding:8px 0 8px 34px;border-top:1px solid #ddd}
.reasons li:first-child{border-top:0}
.reasons li::before{content:counter(r);position:absolute;left:0;top:9px;width:22px;height:22px;border:2px solid var(--ink);border-radius:50%;font:bold 12px/18px ui-monospace,Menlo,monospace;text-align:center}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}td,th{border-bottom:1px solid #ddd;padding:5px 6px;text-align:left}
.starter{white-space:pre-wrap;font:14px/1.45 ui-monospace,Menlo,monospace;border:2px solid var(--ink);padding:10px;background:#fff}
details{margin:16px 0}summary{cursor:pointer;font-weight:bold;padding:6px 0}
ul.claims{padding:0;margin:0}ul.claims li{list-style:none;margin:8px 0;padding:8px 10px;background:#fff;border:2px solid var(--ink)}
ul.claims li.dream{border-style:dashed}
.claimtext.struck{text-decoration:line-through;text-decoration-thickness:2px}
.ruling{font-style:normal;display:block;color:var(--muted);font-size:.92em;margin-top:2px}
.pts{float:right;font:13px ui-monospace,monospace;font-style:normal}
`;

export function renderPage(p: PageData): string {
  const v = p.verdict;
  const winner = v.winner ? p.roads[v.winner] : null;
  const loser = v.winner === "A" ? p.roads.B : v.winner === "B" ? p.roads.A : null;
  const sa = v.scores.A;
  const sb = v.scores.B;
  // Every failure notice shows on the first screen; a failed step must never look like a full trial.
  const notes = [...new Set([...(p.notices ?? []), ...(v.method === "summary" ? [S.summary] : []), ...(v.method === "short" ? [S.short] : []), ...(v.close ? [S.close] : [])])];
  const row = (label: string, a: number, b: number) => `<tr><td>${label}</td><td>${a}</td><td>${b}</td></tr>`;
  const sideBox = (id: "A" | "B") => {
    const r = p.roads[id];
    const sc = v.scores[id];
    return `<div class="side${v.winner === id ? " win" : ""}"><div class="name">${esc(r.name)}</div>
<div class="nums"><span class="before">${sc.pre.total}</span> → <span class="after">${sc.total}</span></div>
${v.winner === id ? `<div class="win-mark">CHOSEN</div>` : ""}</div>`;
  };

  const claimRows = (["A", "B"] as const)
    .flatMap((side) => {
      const sc = v.scores[side];
      const who = esc(p.roads[side].name);
      const facts = sc.facts.map(
        (f) =>
          `<li class="real"><span class="tag">${S.real}</span>${who} · ${f.fact}: <span class="claimtext${f.points > 0 ? "" : " struck"}">${esc(S.factNames[f.fact])}</span> <span class="pts">${f.points} ${S.points}</span>
<span class="ruling"><b>${f.points > 0 ? S.accepted : S.rejected}.</b> ${esc(withDayLabels(f.sentence))}</span></li>`,
      );
      const brief = p.briefs?.[side];
      const imag = sc.imagined.map((r) => {
        const c = brief?.imagined.find((x) => x.id === r.claimId);
        return `<li class="dream"><span class="tag">${S.imagined}</span>${who} · <span class="claimtext${r.points > 0 ? "" : " struck"}">${esc(c?.text ?? "")}</span> (${c ? ref(c.diary) : ""}) <span class="pts">${r.points} ${S.points}</span>
<span class="ruling"><b>${r.points > 0 ? S.accepted : S.rejected}.</b> ${esc(r.reason)}</span></li>`;
      });
      return [...facts, ...imag];
    })
    .join("\n");

  const whenBlock = v.slot
    ? `<div class="when">${t(v.slot.start)} – ${t(v.slot.end)}<small>${esc(day(v.slot.start))}</small></div>`
    : "";

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${S.title} — ${esc(dayLabel(p.trialDate))}</title>
<style>${CSS}</style></head><body>
${KNIT_TOP}
<main>
<div class="top"><b>${S.title}</b><span>${S.verdictHeading} · ${esc(dayLabel(p.trialDate))}</span></div>
<section class="verdict first" aria-label="verdict">
  ${winner ? `<div class="label">${S.doThis}</div><div class="task">${esc(winner.name)}${v.short ? " (15 min)" : ""}</div>${whenBlock}` : `<div class="task">${S.adjourned}</div>`}
  ${notes.length ? `<div class="notice">${notes.map(esc).join("<br>")}</div>` : ""}
  <div class="board" aria-label="scores before and after the trial">${sideBox("A")}${sideBox("B")}</div>
  <div class="label">${S.before} → ${S.after}</div>
  <p class="changed">${S.changedBy}: ${v.changedBy.length ? v.changedBy.map((f) => esc(f in S.factNames ? S.factNames[f as keyof typeof S.factNames] : S.causeNames[f as keyof typeof S.causeNames])).join(" · ") : S.nothingChanged}</p>
</section>
<h3>${S.reasons}</h3><ol class="reasons">${p.reasons.map((x) => `<li>${esc(withDayLabels(x))}</li>`).join("")}</ol>
${loser ? `<p><b>${S.otherWhen} (${esc(loser.name)}):</b> ${esc(v.alsoToday ? `${S.bothToday} ${slot(v.alsoToday)}` : `${slot(v.loserNext)}${v.loserNext && loser.deadline !== null && v.loserNext.end > loser.deadline ? ` ${S.afterDeadline}` : ""}`)}</p>` : ""}
${p.starter.length ? `<h3>${S.starter}</h3><div class="starter">${p.starter.map((x) => esc(withDayLabels(x))).join("\n")}</div>` : ""}
<h3>Score sheet</h3>
<table><tr><th></th><th>${esc(p.roads.A.name)}</th><th>${esc(p.roads.B.name)}</th></tr>
${row(S.rows.room, sa.pre.room, sb.pre.room)}${row(S.rows.waitLoss, sa.pre.waitLoss, sb.pre.waitLoss)}${row(S.rows.postponed, sa.pre.postponed, sb.pre.postponed)}
${row(S.rows.facts, sa.factPoints, sb.factPoints)}${row(S.rows.imagined, sa.imaginedPoints, sb.imaginedPoints)}${row("<b>" + S.rows.total + "</b>", sa.total, sb.total)}</table>
<details><summary>${S.expand}</summary>
<h3>${S.claims}</h3><ul class="claims">${claimRows}</ul>
<h3>${S.diaries}</h3>${p.diaries.map((d) => diaryCard(d, p.flags[d.id] ?? [])).join("\n")}
<h3>${S.exhibits}</h3>${p.exhibits.map((e) => exhibitCard(e, p.fetchedAt)).join("\n")}
<p><small>${S.forks} <code>${esc(p.forkedFrom)}</code>: ${p.roadNames.map((n) => `<code>${esc(n)}</code>`).join(" · ")}. ${S.orchestration}</small></p>
</details>
<footer>${S.footer}<br>${S.demoCal}.</footer>
</main>
${KNIT_BOTTOM}
</body></html>`;
}

/** The page when the court could not sit at all (e.g. the calendar could not be read). */
export function renderAdjourned(trialDate: string, reason: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${S.title} — ${esc(dayLabel(trialDate))}</title><style>${CSS}</style></head>
<body>${KNIT_TOP}<main><div class="top"><b>${S.title}</b><span>${S.verdictHeading} · ${esc(dayLabel(trialDate))}</span></div>
<section class="verdict first"><div class="task">${esc(reason)}</div><p>No task was chosen. Nothing imagined was used.</p></section>
<footer>${S.footer}</footer></main>${KNIT_BOTTOM}</body></html>`;
}
