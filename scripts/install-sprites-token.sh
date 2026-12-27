#!/bin/bash
# Mints a 7-day Sprites token for court-main and writes it straight into
# court-main:~/.yvy-secrets/sprites_token (mode 600). The token value is never
# printed, passed as an argument, or saved anywhere else.
#
#   ./install-sprites-token.sh            # option 1 (brief 4-3): names limited to road-*
#   ./install-sprites-token.sh --wide     # option 2: no name limit (can also delete court-main)
#   ./install-sprites-token.sh --dry-run  # show the request body only
set -euo pipefail
set +x
ORG="personal"

MODE="narrow"; DRY=0
for a in "$@"; do
  case "$a" in
    --wide) MODE="wide" ;;
    --dry-run) DRY=1 ;;
    *) echo "unknown option: $a"; exit 1 ;;
  esac
done

BODY="$(MODE="$MODE" python3 -I -c '
import json, os
actions = ["read", "create", "fork", "exec", "fs", "destroy", "services", "automations", "update"]
body = {
    "description": "you-v-you court-main (7 days)",
    "ttl": 7 * 24 * 3600,
    "max_sprites": 100,
    "sprites": {"*": actions},
}
if os.environ["MODE"] == "narrow":
    body["name_prefix"] = "road-"
    body["sprites"] = {"court-main": ["read", "fork"], "*": actions}
print(json.dumps(body))')"

if [ "$DRY" = "1" ]; then echo "$BODY"; exit 0; fi

fly auth whoami >/dev/null 2>&1 || { echo "STOP: not logged in to Fly.io (run: fly auth login)."; exit 1; }
if fly sprites exec -o "$ORG" -s court-main -- sh -c 'test -s ~/.yvy-secrets/sprites_token' 2>/dev/null; then
  echo "STOP: court-main already has a Sprites token. Nothing was changed."
  exit 1
fi

META="$(mktemp -t yvy-token-meta)"
trap 'rm -f "$META"' EXIT
printf '%s' "$BODY" \
  | fly sprites api -o "$ORG" /v1/tokens -X POST -H 'Content-Type: application/json' --data-binary @- 2>/dev/null \
  | META="$META" python3 -I -c '
import json, os, sys
t = sys.stdin.read(); i = t.find("{")
try:
    j = json.loads(t[i:]) if i >= 0 else {}
except Exception:
    j = {}
tok = j.get("token")
with open(os.environ["META"], "w") as f:
    json.dump({"id": j.get("id"), "expires_at": j.get("expires_at"), "ok": bool(tok),
               "error": None if tok else str(j.get("error") or j.get("message") or "no token in answer")[:200]}, f)
if tok:
    sys.stdout.write(tok)' \
  | fly sprites exec -o "$ORG" -s court-main -- sh -c 'umask 077; mkdir -p ~/.yvy-secrets; t=$(cat); [ -n "$t" ] && printf "%s\n" "$t" > ~/.yvy-secrets/sprites_token'

python3 -I -c '
import json, sys
m = json.load(open(sys.argv[1]))
if m["ok"]:
    print("Installed Sprites token on court-main (id " + str(m["id"]) + ", expires " + str(m["expires_at"]) + ")")
else:
    print("FAIL minting token: " + str(m["error"])); sys.exit(1)' "$META"
fly sprites exec -o "$ORG" -s court-main -- sh -c 'stat -c "court-main token file: mode %a, %s bytes" ~/.yvy-secrets/sprites_token'
