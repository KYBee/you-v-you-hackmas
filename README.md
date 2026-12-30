# You v. You

A personal agent for evenings when you can't decide which of two tasks to do tomorrow.
Two copies of the agent each live out one choice in their own Sprite, then argue it out in a small court.
In the morning you get **one** task with a start and end time.

Built for Fly.io Hack-mas 2026 on [Sprites](https://docs.fly.io/sprites/). Demo calendar: a **public** Google calendar with **fictional events**.

![Verdict screen on a phone](docs/media/verdict-phone.png)

![Draft demo (silent, captions)](docs/media/demo.gif)

## How a case runs

1. **Intake (evening).** You file two tasks: name, minutes (travel included), deadline, how often you've put it off, and, optionally, past calendar events of that task. One model call checks that this is an ordinary task the app should handle; anything about health, legal or money matters, ending a relationship, danger or self-harm is not filed.
2. **Evidence.** `court-main` reads the calendar through a Sprites **Custom API connector** and turns each entry into a numbered exhibit (E1, E2, …).
3. **Two roads.** Two Sprites are forked from a clean checkpoint, `road-base`, that holds only Node and a pinned Claude Code. Each road imagines its side's tomorrow as three moments, writes a ten-minute starter note, then — after both days are revealed — picks fact issues, makes up to two imagined claims and may object to one of the other side's.
4. **Judge.** Code computes the facts. A judge model hears only the imagined claims, twice and in reverse order the second time. It sees each claim, the imagined entry it cites and any objection — not the calendar titles, the scores or side labels.
5. **Morning re-check.** The calendar is read again; if an entry changed, everything is recomputed and claims that leaned on the changed entry score 0.
6. **Verdict.** One task, its time slot, the score before and after the trial, three sentences of reasons, and when the other task fits next.

**Who does what.** `court-main` (a Sprite) reads the calendar, runs the intake screen, keeps the records and makes the intake, judge and reasons calls. **The forking and deleting of the road Sprites is done by a small orchestrator on the owner's Mac mini** (`src/mac/`), using the owner's `fly` login. The Sprites do not fork themselves: we tested scoped Sprites tokens and could not find one that lets `court-main` fork roads without also being able to delete `court-main` itself (`docs/checks.md`).

## The score (100 points)

90 points are computed by code from calendar times and your own answers. Imagination is worth at most 10.

| Part | Points | How |
|---|---|---|
| Room in the day | 20 | Longest free slot (07:00–22:30, 15 minutes kept around each event) minus the task's length: 60+ min → 20, 30+ → 14, 0+ → 8 |
| What waiting costs | 25 | Days from the trial day to the deadline: 0 or past → 25, 1–2 → 20, 3–7 → 12, 8–14 → 6 |
| Times postponed | 15 | 0 → 0, 1 → 5, 2 → 10, 3+ → 15 |
| Fact: tomorrow is the last chance | 15 | Later days (to the deadline, or 7 days) on which the task still fits: 0 → 15, 1 → 10, 2 → 5 |
| Fact: the other task can wait | 10 | The other task fits on at least one later day |
| Fact: not done lately | 5 | Only with past events you picked; the last one is more than 7 days back |
| Imagined claims | ≤ 10 | 5 each, only if the judge accepts it both times with a quote copied from the cited entry |

A fact only counts if that side's advocate raises it; raising one that turns out false costs nothing. If only one task fits tomorrow, it wins. If both fit and the totals are within 5 points, the shorter task wins. If neither fits, the more urgent one gets 15 minutes. Otherwise court is adjourned.

## Real vs. imagined

| Label | Looks like | Means |
|---|---|---|
| **REAL** | solid border, black label | read from the calendar, or a fact decided by code |
| **YOU SAID** | double border, handwriting | what you typed at intake |
| **IMAGINED** | dashed border, italic, hatched paper | written by a model; never used for the verdict text, the times or the 90 points |

The labels differ in border and type, not just colour, so they stay apart in black and white. Rejected claims stay on the page with the claim text struck through.

## Example trial (real run on Sprites)

Trial day 2026-12-29. Gym (100 min, no deadline, put off twice) vs. a blog draft (120 min, due 2027-01-02, never put off). The demo calendar has work 08:30–18:00, dinner 19:00–20:00 and a family trip from Dec 31 to Jan 2.

- Before the trial: **Gym 24 · Blog draft 20**.
- The gym's "not done lately" is rejected: the calendar has a gym session on Sunday Dec 27.
- The blog's "tomorrow is the last chance" (15) and "the gym can wait" (10) are upheld.
- After the trial (third of four full runs): **Gym 34 · Blog draft 50**. Verdict: **Blog draft, 20:15–22:15**. The gym next fits on 2027-01-03 07:00–08:40.

Imagined points change from run to run; the five full runs on Sprites ended 29–30, 24–45, 34–50, 34–55 and 34–55 (`docs/checks.md`).

**It runs unattended end to end.** The fifth run was started once by a scheduled job on the Mac mini, with no one at the keyboard: it read the case filed on the intake screen, forked both roads, made 11 model calls (12 with the intake check), deleted both roads, confirmed the Sprite list was empty and produced the verdict (Blog draft 20:15–22:15, 34–55). court-main went back to sleep afterwards.

## Safety and permissions

- **Roads** have no secrets on disk, no automations, no services of ours, a private URL and a $0.50 spend limit. Their internet is narrowed to `api.anthropic.com`. From a road we checked that the connector, other Sprites, `court-main`, the Sprites API and the other road are all refused or unreachable, and that a road cannot change its own network policy.
- **The Claude login token** lives in one owner-only file on `court-main`. For a road it is piped in for a single run and exists only in that process's environment.
- **The model has no tools.** Built-in tools, MCP servers, slash commands, skills and auto-loaded settings are off; the only tool left is the structured-answer one. Every answer must match a JSON schema.
- **Calendar connector:** only Sprites whose name starts with `court-main`, only the path `/basic.ics`; other paths are refused (403) and writes are refused (405).
- **The intake screen** is a private Sprite service: without signing in to Fly.io the URL redirects to the login page.
- Calendar titles you send to the model go to the model provider. That is one reason the demo uses a fictional calendar.

## Limits

- **The advocates choose which facts to raise.** The points for a fact are computed by code, but whether a fact is raised is the model's choice, so calendar titles and the imagined days can affect the 90 points indirectly.
- **The intake screen has no login of its own**; it relies on the private Sprite URL and listens only on 127.0.0.1.
- **No nightly schedule is switched on.** The 01:00 / 04:00 / 06:30 runs are not installed; each trial so far was started by hand or by a one-time scheduled job on the Mac mini.
- The Mac mini must be on for a trial; the Sprites alone cannot fork their own roads.
- If a fork fails, the court gives a summary judgment instead of the separate-folder fallback in the brief.
- The reasons check rejects reasons that name the wrong winner or add numbers, but it cannot catch every new fact written without numbers.
- One user, two choices, English screens.

## Run it

Needs Node 26+, `flyctl` 0.5.34+ logged in to a Sprites 2 organization (add `-o <org>` to the `fly sprites` commands), and a Claude subscription.

```sh
npm ci
npm test                                   # 54 tests, no network
fly sprites create court-main --skip-console --max-cpus 1 --max-ram-gb 2
# make the clean checkpoint before any secret, service or automation exists:
fly sprites api -s court-main /checkpoint -X POST -H 'Content-Type: application/json' -d '{"id":"road-base"}'
# put the Claude token (claude setup-token) in court-main:~/.yvy-secrets/claude_token yourself (mode 600)
git archive --format=tar HEAD | fly sprites exec -s court-main -- sh -c 'mkdir -p ~/app && tar -x -C ~/app && cd ~/app && npm ci --omit=dev'
fly sprites services register -s court-main intake --port 8081 --cwd /home/sprite/app --cmd 'node src/intake/server.ts 8081'
node src/mac/trial.ts example 1            # or court:YYYY-MM-DD for a case filed on the intake screen
```

The calendar connector is created once with the Sprites Connectors API (`POST /v1/oauth/connections/custom_api`): a Custom API connector named `demo-calendar`, URL-path auth, `access_policy` with `name_prefix: "court-main"`, `allow_all: false` and `allowed_endpoints: ["/basic.ics"]`.

## Built with

Claude Code (Claude Opus 5.5) wrote the code. OpenAI Codex did a read-only review. In the app, Claude Sonnet plays the two roads and screens intake, and Claude Opus is the judge and writes the reasons. Libraries: [ical.js](https://github.com/kewisch/ical.js) (MPL-2.0); dev: TypeScript, Playwright.

## License

MIT — see [LICENSE](LICENSE). The one runtime dependency, [ical.js](https://github.com/kewisch/ical.js), is licensed separately under MPL-2.0 and is used unmodified. Dev tools: TypeScript and Playwright (Apache-2.0), @types/node (MIT).

*Imagined entries are fiction written by AI. They are not predictions.*
