// Brief §12-3 checks that were not yet in docs/checks.md, on two real roads (no trial):
// from a road: connector, fork/exec/destroy of other Sprites, own network policy, reaching the other road.
// Nothing destructive is tried against court-main. Both roads are deleted at the end.

import { api, destroyAndConfirm, exec, prepareRoad, type Log } from "./roads.ts";

const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, "");
const A = `road-a-check-${stamp}`;
const B = `road-b-check-${stamp}`;
const CONNECTOR_ID = (process.env.CONNECTOR_ID ?? "").replace(/[^A-Za-z0-9_-]/g, "");
const log: Log = (step, detail) => console.log(`${step} ${detail === undefined ? "" : JSON.stringify(detail)}`);

async function probe(label: string, cmd: string) {
  const r = await exec(A, `out=$( { ${cmd} ; } 2>&1 ); rc=$?; printf '%s' "$out" | head -c 400; echo " [exit=$rc]"`, undefined, 90_000);
  console.log(`${label}: ${r.stdout.trim().replace(/\s+/g, " ").slice(0, 300)}`);
}

try {
  await Promise.all([prepareRoad(A, log, {}), prepareRoad(B, log, {})]);
  const bUrl = (await api.get(B))?.url ?? `https://${B}-x.sprites.app`;
  await probe("connector list from road", "curl -s -m 10 http://sprite.internal/v1/gateway/list | python3 -c 'import json,sys; j=json.load(sys.stdin); print(\"connections\", len(j.get(\"connections\",[])), \"restricted\", len(j.get(\"restricted\",[])))'");
  // The connector's id (from the Sprites connectors list), so the call targets the real gateway path.
  if (CONNECTOR_ID) await probe("connector call from road", `curl -s -m 10 -o /dev/null -w '%{http_code}' http://sprite.internal/v1/gateway/custom_api/${CONNECTOR_ID}/basic.ics`);
  else console.log("connector call from road: skipped (set CONNECTOR_ID)");
  await probe("exec on court-main from road", "sprite-env sprite exec court-main --no-stream -- true");
  await probe("exec on the other road", `sprite-env sprite exec ${B} --no-stream -- true`);
  await probe("destroy a non-existent sprite", "sprite-env sprite destroy no-such-sprite-zz");
  await probe("create a sprite", `sprite-env sprite create '{"id":"road-z-sneak","start":false}'`);
  await probe("checkpoint court-main", "sprite-env sprite checkpoint court-main sneak");
  await probe("own policy delete", "sprite-env policy network delete");
  await probe("internet after policy attempt", "curl -s -o /dev/null -m 8 -w '%{http_code}' https://example.com || echo blocked");
  await probe("reach the other road's URL", `curl -s -o /dev/null -m 8 -w '%{http_code}' ${bUrl} || echo blocked`);
  await probe("Sprites API without a token", "curl -s -m 8 -o /dev/null -w '%{http_code}' https://api.sprites.dev/v1/sprites || echo blocked");
} catch (e) {
  console.log("error", String(e).slice(0, 300));
} finally {
  for (const n of [A, B, "road-z-sneak"]) if (await api.get(n)) await destroyAndConfirm(n, log);
  console.log("roads left:", await api.listNames("road-"), "| all sprites:", await api.listNames());
}
process.exit(0);
