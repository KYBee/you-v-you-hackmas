#!/bin/sh
# Runs on a road. usage: road-run-model.sh <json|stream-json>. The Claude token arrives on stdin and lives only in this process env.
IFS= read -r T
export CLAUDE_CODE_OAUTH_TOKEN="$T" DISABLE_AUTOUPDATER=1 DISABLE_TELEMETRY=1 DISABLE_ERROR_REPORTING=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
unset T
mkdir -p /tmp/run && cd /tmp/run
FMT="$1"; EXTRA=""; [ "$FMT" = "stream-json" ] && EXTRA="--verbose"
SCHEMA='{"type":"object","properties":{"road":{"type":"string","enum":["A","B"]},"moment":{"type":"string","maxLength":140}},"required":["road","moment"],"additionalProperties":false}'
exec claude -p --model sonnet --tools "" --strict-mcp-config --mcp-config '{"mcpServers":{}}' \
  --disable-slash-commands --setting-sources "" --safe-mode --no-session-persistence \
  --output-format "$FMT" $EXTRA --json-schema "$SCHEMA" \
  --system-prompt "You are one road in a test run. Answer only with the JSON the schema asks for." \
  "You are road ${ROAD}. Imagine one ordinary moment of tomorrow evening in under 80 characters. This is fake test content."
