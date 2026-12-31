# You v. You

**Can't decide between two things to do tomorrow? Two copies of your agent each live out one choice, then take each other to court. You get one task, with a start and end time.**

<p align="center">
  <img src="docs/media/demo.gif" width="440" alt="43-second demo, silent with captions: two copies of the same person, one for the gym and one for a blog draft, argue in court. The calendar decides and the blog draft wins, 34 to 50">
  <img src="docs/media/verdict-phone.png" width="204" alt="The verdict on a phone: Blog draft, 20:15 to 22:15, Gym 24 to 34, Blog draft 20 to 50">
</p>

<p align="center"><em>43-second demo: a drawn re-enactment of a real run on Sprites. The scores, dates and quoted diary lines are from that run; the courtroom is drawn and the spoken lines are shortened for the video. The calendar is a public demo calendar with fictional events.</em></p>

Built for [Fly.io Hack-mas 2026](https://fly.io/hackmas/) on [Sprites](https://docs.fly.io/sprites/).

## Why it needs Sprites

The two tomorrows are two real computers, not two prompts in one chat.

- **Checkpoint and fork:** both Sprites are forked from one clean checkpoint, so each side starts from the same place and cannot see the other's day until both are finished.
- **Connector:** a Custom API connector named `demo-calendar` reads the calendar. Only the court's Sprite can use it, and only to read one file.
- **Network policy:** the forked Sprites are limited to the model's address, `api.anthropic.com`.
- **Throwaway:** both forks are deleted before the verdict. The court's Sprite goes back to sleep.

## A real trial

Gym (100 minutes, no deadline, put off twice) against a blog draft (120 minutes, due January 2, never put off). The trial day is December 29, 2026, and only one evening slot is free.

| | Gym | Blog draft |
|---|---|---|
| Before the trial | **24** | 20 |
| Facts upheld in court | 0 | 25 |
| Imagined claims accepted | 10 | 5 |
| After the trial | 34 | **50** |

**Verdict:** blog draft, 20:15–22:15. The gym next fits on January 3, 07:00–08:40.

The gym was winning until the calendar was checked:

- **Rejected:** the gym's "not done lately". The calendar has a gym session on Sunday, December 27.
- **Upheld:** the blog's "tomorrow is the last chance" (15 points). A party and a family trip leave no other room before the deadline.
- **Upheld:** the blog's "the other task can wait" (10 points). The gym still fits on three later days.

This was the third of five full runs on Sprites. Imagined points change from run to run. The five ended 29–30, 24–45, 34–50, 34–55 and 34–55 (gym–blog). The gym won the first one as the shorter task in a close call ([test records, in Korean](docs/checks.md)).

**It runs unattended end to end.** A one-time scheduled job on the Mac mini started the fifth run with no one at the keyboard. It read the case filed on the intake screen, forked both roads, made 11 model calls (12 with the intake check), deleted both roads, confirmed that they were gone from the Sprite list and produced the verdict (blog draft, 34–55).

## How a case runs

1. **Intake.** You file two tasks: name, minutes (travel included), deadline, how often you've put it off and, optionally, past calendar events of that task. One model call checks that this is an ordinary task the app should handle. Anything about health, legal or money matters, ending a relationship, danger or self-harm is not filed.
2. **Evidence.** `court-main` reads the calendar through the connector and turns each entry into a numbered exhibit (E1, E2, …).
3. **Two roads.** Two Sprites are forked from the checkpoint `road-base`, which holds only Node and a pinned Claude Code. Each road imagines its side's tomorrow as three moments and writes a ten-minute starter note. After both days are revealed, each side picks fact issues, makes up to two imagined claims and may object to one of the other side's.
4. **Judge.** Code computes the facts. A judge model hears only the imagined claims, twice, in reverse order the second time. It sees each claim, the imagined entry it cites and any objection. It does not see the calendar titles, the scores or the side labels.
5. **Re-check.** The calendar is read again. If an entry changed, everything is recomputed and claims that leaned on the changed entry score 0.
6. **Verdict.** One task, its time slot, the score before and after the trial, three sentences of reasons, and when the other task fits next.

### What runs where

| Where | What it does |
|---|---|
| `court-main` (Sprite) | Reads the calendar through the connector, serves the intake screen, makes the intake, judge and reasons calls, and keeps the records and the verdict page |
| `road-a-…`, `road-b-…` (Sprites) | Live out one choice each, write the claims and objections, then get deleted |
| The owner's Mac mini (`src/mac/trial.ts`) | Runs the trial steps, computes the scores and draws the verdict page; forks and deletes the roads, using the owner's `fly` login |

**The Sprites do not fork themselves.** We tested scoped Sprites tokens and could not find one that lets `court-main` fork roads without also being able to delete `court-main` itself.

## Real vs. imagined

| Label | Looks like | Means |
|---|---|---|
| **REAL** | solid border, black label | read from the calendar, or a fact decided by code |
| **YOU SAID** | double border, handwriting | what you typed at intake |
| **IMAGINED** | dashed border, italic, hatched paper | written by a model; never used for the verdict text, the times or the 90 points |

The labels differ in border and type, not just colour, so they stay apart in black and white. Rejected claims stay on the page with the claim text struck through.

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

A fact only counts if that side's advocate raises it; raising one that turns out false costs nothing. If only one task fits tomorrow, it wins. If both fit and the totals are less than 5 points apart, the shorter task wins. If neither fits, the more urgent one gets 15 minutes. Otherwise court is adjourned.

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
- The Mac mini must be on for a trial: it runs the trial steps and the scoring, and the Sprites alone cannot fork their own roads.
- If a fork fails, the court gives a summary judgment on the evidence alone.
- The reasons check rejects reasons that name the wrong winner or add numbers, but it cannot catch every new fact written without numbers.
- One user, two choices, English screens.

## Run it

Needs Node 26+, `flyctl` 0.5.34+ logged in to a Sprites 2 organization (add `-o <org>` to the `fly sprites` commands), and a Claude subscription. The Mac-side scripts use the organization `personal`; set `FLY_ORG=<org>` to use another.

```sh
npm ci
npm test                                   # 60 tests, no network
fly sprites create court-main --skip-console --max-cpus 1 --max-ram-gb 2
# make the clean checkpoint before any secret, service or automation exists:
fly sprites api -s court-main /checkpoint -X POST -H 'Content-Type: application/json' -d '{"id":"road-base"}'
# put the Claude token (claude setup-token) in court-main:~/.yvy-secrets/claude_token yourself (mode 600)
git archive --format=tar HEAD | fly sprites exec -s court-main -- sh -c 'mkdir -p ~/app && tar -x -C ~/app && cd ~/app && npm ci --omit=dev'
fly sprites services register -s court-main intake --port 8081 --cwd /home/sprite/app --cmd 'node src/intake/server.ts 8081'
fly sprites spend-limit set court-main <usd>
```

Before the first trial, create the calendar connector once with the Sprites Connectors API (`POST /v1/oauth/connections/custom_api`): a Custom API connector named `demo-calendar`, URL-path auth, `access_policy` with `name_prefix: "court-main"`, `allow_all: false` and `allowed_endpoints: ["/basic.ics"]`. Then start a trial from the Mac:

```sh
node src/mac/trial.ts example 1            # or court:YYYY-MM-DD for a case filed on the intake screen
```

- The trial first reads court-main's monthly spend estimate from the Sprites API. If court-main has no spend limit or the API gives no estimate, it stops with exit 4 before forking anything. It also stops once the estimate reaches 70¢.
- The `example` case (`EXAMPLE_CASE` in `src/night/pipeline.ts`) only runs on a calendar with an event titled `Gym` on 2026-12-27 and an event titled `Blog post due` on 2027-01-02. Without them it stops with a `no exhibit` error (exit 1).

## Built with

Claude Code (Claude Opus 5.5) wrote the code. OpenAI Codex did a read-only review. In the app, Claude Sonnet plays the two roads and screens intake, and Claude Opus is the judge and writes the reasons. Libraries: [ical.js](https://github.com/kewisch/ical.js) (MPL-2.0); dev: TypeScript, Playwright.

## License

MIT — see [LICENSE](LICENSE). The one runtime dependency, [ical.js](https://github.com/kewisch/ical.js), is licensed separately under MPL-2.0 and is used unmodified. Dev tools: TypeScript and Playwright (Apache-2.0), @types/node (MIT).

*Imagined entries are fiction written by AI. They are not predictions.*
