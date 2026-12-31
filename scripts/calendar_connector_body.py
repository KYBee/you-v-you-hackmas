"""Reads the secret iCal address from stdin and prints the connector JSON body.

The body on stdout contains the address's private key, so stdout is meant for a pipe
(connect-demo-calendar.sh sends it straight to the Sprites API). The address never
appears in arguments or error messages. Run with python3 -I.
Exit 2 = the input is not a Google private iCal address; nothing is printed to stdout.
"""

import json
import re
import sys

PATTERN = re.compile(
    r"^https://calendar\.google\.com/calendar/ical/(?P<cal>[A-Za-z0-9._%\-]+)/(?P<key>private-[0-9a-f]{16,})/basic\.ics$"
)


def main() -> int:
    url = sys.stdin.read().strip()
    m = PATTERN.match(url)
    if not m:
        if "/public/basic.ics" in url:
            reason = "this is the PUBLIC address; copy the one labeled 'Secret address in iCal format'"
        elif not url.startswith("https://calendar.google.com/calendar/ical/"):
            reason = "this is not a Google Calendar iCal address"
        else:
            reason = "the address does not look like .../private-<code>/basic.ics"
        print(f"STOP: {reason}. Nothing was created.", file=sys.stderr)
        return 2
    body = {
        "name": "demo-calendar",
        "description": "Demo calendar (fictional events) for You v. You",
        "base_api_url": f"https://calendar.google.com/calendar/ical/{m.group('cal')}",
        "access_token": m.group("key"),
        "auth_method": "url_path",
        "auth_url_path_template": "/{token}",
        "test_url": "/basic.ics",
        "access_policy": {
            "name_prefix": "court-main",
            "allow_all": False,
            "allowed_endpoints": ["/basic.ics"],
        },
    }
    sys.stdout.write(json.dumps(body))
    return 0


if __name__ == "__main__":
    sys.exit(main())
