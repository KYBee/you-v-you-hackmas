#!/bin/bash
# Connects the Demo calendar to Fly.io as the "demo-calendar" Custom API connector.
# You paste the secret iCal address once; it is read without echo and only ever
# travels through pipes (never an argument, file, log or error message).
set -euo pipefail
set +x
unset HISTFILE

HERE="$(cd "$(dirname "$0")" && pwd)"
ORG="${FLY_ORG:-personal}"
API="/v1/oauth/connections"

say() { printf '%s\n' "$*"; }

fly auth whoami >/dev/null 2>&1 || { say "STOP: not logged in to Fly.io (run: fly auth login)."; exit 1; }

existing="$(fly sprites api -o "$ORG" "$API" 2>/dev/null | python3 -I -c '
import json, sys
t = sys.stdin.read()
try:
    j = json.loads(t[t.find("{"):]) if "{" in t else {}
    print(sum(1 for c in j.get("connections", []) if c.get("name") == "demo-calendar") if "connections" in j else "unknown")
except ValueError:
    print("unknown")')"
if [ "$existing" = "unknown" ]; then
  say "STOP: could not read the connector list from the Sprites API. Nothing was changed."
  exit 1
fi
if [ "$existing" != "0" ]; then
  say "STOP: a connector named demo-calendar already exists. Nothing was changed."
  exit 1
fi

say "Paste the Demo calendar's 'Secret address in iCal format', then press Enter."
say "(Nothing will show while you paste.)"
IFS= read -rs SECRET_URL || true
say ""

body_ok=1
BODY="$(printf '%s' "$SECRET_URL" | python3 -I "$HERE/calendar_connector_body.py")" || body_ok=0
SECRET_URL=""; unset SECRET_URL
if [ "$body_ok" != "1" ]; then exit 2; fi

resp="$(printf '%s' "$BODY" | fly sprites api -o "$ORG" "$API/custom_api" -X POST \
  -H 'Content-Type: application/json' --data-binary @- 2>&1)" || true
BODY=""; unset BODY

printf '%s' "$resp" | python3 -I -c '
import json, re, sys
t = sys.stdin.read()
t = re.sub(r"private-[0-9a-f]+", "private-<hidden>", t)
i = t.find("{")
try:
    j = json.loads(t[i:]) if i >= 0 else {}
except Exception:
    j = {}
c = j.get("connection", j)
if isinstance(c, dict) and c.get("id"):
    print("Created connector demo-calendar (" + str(c.get("id")) + ")")
    sys.exit(0)
err = j.get("error") or j.get("message") or t.strip().splitlines()[-1:] or "unknown error"
print("FAIL creating connector: " + str(err)[:300])
sys.exit(1)'

say "Checking from court-main..."
fly sprites exec -o "$ORG" -s court-main -- sh -lc 'cd ~/app && node src/night/calcheck.ts'
