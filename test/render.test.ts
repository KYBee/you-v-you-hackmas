// The verdict page: readable dates and one row per reason. Display only; records stay as saved.

import { test } from "node:test";
import assert from "node:assert/strict";
import { hold } from "../src/court/trial.ts";
import { dayLabel, withDayLabels } from "../src/ui/dates.ts";
import { renderAdjourned, renderPage } from "../src/ui/render.ts";
import { TRIAL, at, briefs, diaries, exhibits, judgeAcceptAll, roads } from "./fixtures/example9.ts";
import { S } from "../src/ui/strings.ts";

// The three sentences the reasons call returned in the third run on Sprites.
const saved = [
  "Blog draft wins the slot on 2026-12-29 from 20:15 to 22:15, moving from 20 to 50 points while Gym went from 24 to 34.",
  "Blog draft's claims held up: no later day before its deadline has room for 120 minutes, and Gym fits on 3 later days, first on 2027-01-03.",
  "Gym's claims were rejected, as 3 later days have room for its 100 minutes, Blog draft fits on no later day, and the calendar has an event on 2026-12-27.",
];

function draw(reasons: string[], over: Record<string, unknown> = {}): string {
  const { a, b } = roads();
  const br = briefs();
  const text = (id: string) => diaries.find((d) => d.id === [...br.a.imagined, ...br.b.imagined].find((c) => c.id === id)!.diary)!.text;
  const h = hold({ trialDate: TRIAL, exhibits: exhibits(), a, b, diaries, briefs: br, judge: (ids: string[]) => judgeAcceptAll(ids, text) });
  return renderPage({
    caseId: TRIAL,
    trialDate: TRIAL,
    roads: { A: a, B: b },
    exhibits: exhibits(),
    fetchedAt: "2026-12-28T14:42:10.000Z",
    diaries,
    flags: Object.fromEntries(h.flags),
    briefs: { A: br.a, B: br.b },
    objections: { A: null, B: null },
    verdict: { ...h.verdict, ...over },
    reasons,
    starter: ["Blog draft: first 10 minutes", "Deadline is 2027-01-02 22:30."],
    forkedFrom: "court-main @ road-base",
    roadNames: ["road-a-2026-12-29-3", "road-b-2026-12-29-3"],
  });
}

test("dates read as weekday, month and day; anything else is left alone", () => {
  assert.equal(dayLabel("2026-12-29"), "Tue, Dec 29");
  assert.equal(dayLabel("2027-01-03"), "Sun, Jan 3");
  assert.equal(dayLabel("2026-02-30"), "2026-02-30");
  assert.equal(dayLabel("tomorrow"), "tomorrow");
  assert.equal(withDayLabels("first on 2027-01-03."), "first on Sun, Jan 3.");
  assert.equal(withDayLabels("road-a-2026-12-29-3"), "road-a-2026-12-29-3"); // Sprite names stay whole
});

test("the page shows each reason on its own row and no raw date outside Sprite names", () => {
  const before = [...saved];
  const html = draw(saved);
  assert.deepEqual(saved, before); // drawing never edits the record
  const list = /<ol class="reasons">(.*?)<\/ol>/s.exec(html)![1];
  assert.equal(list.match(/<li>/g)!.length, 3);
  assert.ok(list.includes("wins the slot on Tue, Dec 29 from 20:15 to 22:15"));
  assert.ok(html.includes("20:15 – 22:15<small>Tue, Dec 29</small>"));
  assert.ok(html.includes("Sun, Jan 3, 07:00–08:40"));
  assert.ok(html.includes("the calendar has an event on Sun, Dec 27."));
  assert.doesNotMatch(html.replace(/road-[ab]-[\d-]+/g, ""), /\d{4}-\d{2}-\d{2}/);
});

test("reasons are still escaped, and the adjourned page shows the day label", () => {
  assert.ok(draw(["<b>2026-12-29</b>"]).includes("<li>&lt;b&gt;Tue, Dec 29&lt;/b&gt;</li>"));
  assert.ok(renderAdjourned("2026-12-29", "Adjourned").includes("The court rules · Tue, Dec 29"));
});

test("the other task's next slot is marked when it falls after that task's deadline", () => {
  // If the gym had won, the blog (due Jan 2) would next fit on Jan 3.
  const html = draw(saved, { winner: "A", alsoToday: null, loserNext: { start: at("2027-01-03", "07:00"), end: at("2027-01-03", "09:00") } });
  assert.match(html, /Sun, Jan 3, 07:00–09:00 \(after its deadline\)/);
  assert.doesNotMatch(draw(saved), new RegExp(S.afterDeadline.replace(/[()]/g, "\\$&")));
});
