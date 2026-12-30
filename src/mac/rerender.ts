// Re-draws a saved trial's verdict page with the current screen code, from its stored records.
// Never touches the original files: writes .local/renders/<case>/verdict.html.
// usage: node src/mac/rerender.ts 2026-12-29/attempt-3

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { hold } from "../court/trial.ts";
import { renderPage } from "../ui/render.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const id = process.argv[2] ?? "2026-12-29/attempt-3";
const dir = join(root, ".local/cases", id);
const r = (n: string) => JSON.parse(readFileSync(join(dir, `${n}.json`), "utf8"));
const c = r("01-case");
const a = c.roads.A;
const b = c.roads.B;
const ex = r("02-exhibits");
const diaries = r("03-diaries");
const starters = r("04-starters");
const briefs = r("05-claims").briefs;
const objections = r("06-objections");
const roads = r("07-roads");
const v = r("10-verdict");
const flags = hold({ trialDate: c.trialDate, exhibits: ex.exhibits, a, b, diaries, briefs, judge: null }).flags;
const html = renderPage({
  caseId: id,
  trialDate: c.trialDate,
  roads: { A: a, B: b },
  exhibits: ex.exhibits,
  fetchedAt: ex.fetchedAt,
  diaries,
  flags: Object.fromEntries(flags),
  briefs: { A: briefs.a, B: briefs.b },
  objections,
  verdict: v.verdict,
  reasons: v.reasons,
  starter: v.verdict.winner ? starters[v.verdict.winner] : [],
  forkedFrom: "court-main @ road-base",
  roadNames: roads.roads,
  notices: v.notices ?? [],
});
const out = join(root, ".local/renders", id);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "verdict.html"), html);
console.log(join(out, "verdict.html"));
