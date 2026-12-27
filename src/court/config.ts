// Every number the judge uses lives here (brief §7).

export const COURT = {
  timeZone: "Asia/Seoul",
  dayStart: 7 * 60, // 07:00
  dayEnd: 22 * 60 + 30, // 22:30
  bufferMinutes: 15, // kept free before and after each timed event
  deadlineMinuteOfDay: 22 * 60 + 30, // a date-only deadline means 22:30 that day
  shortTaskMinutes: 15,
  lookaheadDays: 7,
  pastLookbackDays: 14,

  room: [
    { minSlack: 60, points: 20 },
    { minSlack: 30, points: 14 },
    { minSlack: 0, points: 8 },
  ],
  waitLoss: [
    { maxDays: 0, points: 25 },
    { maxDays: 2, points: 20 },
    { maxDays: 7, points: 12 },
    { maxDays: 14, points: 6 },
  ],
  postponed: [0, 5, 10, 15], // index = times postponed, 3 means "3 or more"

  f1ByDays: [15, 10, 5], // index = number of later days that fit; 3+ gives 0
  f2Points: 10,
  f3Points: 5,
  f3StaleAfterDays: 7, // the last chosen past event must be more than this many days back

  imaginedPerClaim: 5,
  imaginedCapPerRoad: 10,
  imaginedClaimsPerRoad: 2,

  closeMargin: 5, // a gap below this is "a close call"
} as const;
