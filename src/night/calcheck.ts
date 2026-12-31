// Runs on court-main: reads the Demo calendar through the connector and
// prints counts only, then checks that other paths and writes are refused.

import { readIcs } from "../calendar/ical.ts";
import { ICS_PATH, calendarBaseUrl, fetchIcs } from "../calendar/gateway.ts";
import { COURT } from "../court/config.ts";
import { zoned } from "../court/time.ts";

const got = await fetchIcs();
if (!got.ok) {
  console.log(`FAIL calendar read: ${got.error}`);
  process.exit(1);
}
const from = zoned("2026-12-20", 0, COURT.timeZone);
const to = zoned("2027-01-10", 0, COURT.timeZone);
const entries = readIcs(got.text, from, to);
const work = entries.filter((e) => e.raw === "Work").length;

const base = (await calendarBaseUrl())!;
const other = await fetch(`${base}/other.ics`);
const write = await fetch(`${base}${ICS_PATH}`, { method: "POST", body: "x" });

console.log(`calendar entries 12-20..01-10: ${entries.length} (Work occurrences: ${work})`);
// A refusal means the connector's policy answered: 403 for another path, 405 for a write. A 500 is not a refusal.
console.log(`other path: HTTP ${other.status}${other.status === 403 ? " (refused)" : " (NOT the expected 403)"}`);
console.log(`write request: HTTP ${write.status}${write.status === 405 ? " (refused)" : " (NOT the expected 405)"}`);
// Pass = the connector reads iCal and refuses the rest. The counts only say whether this is the demo calendar.
const pass = other.status === 403 && write.status === 405;
const demo = entries.length === 9 && work === 4;
console.log(pass ? `OK calendar is connected${demo ? " (demo calendar)" : " (not the demo calendar: 9 entries and 4 Work expected for the example case)"}` : "CHECK the refusals above");
process.exit(pass ? 0 : 1);
