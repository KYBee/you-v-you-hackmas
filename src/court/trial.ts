// One full hearing from frozen inputs to a verdict. No model calls here:
// the judge's answers come in as data so the whole thing is testable.

import {
  decide,
  diaryFlags,
  knownNumbers,
  scoreHeard,
  scoreRoad,
  screenImagined,
  type ImaginedResult,
  type Verdict,
} from "./scoring.ts";
import type { Brief, DiaryEntry, DiaryFlag, Exhibit, JudgeRuling, Road } from "./types.ts";

export interface HearingInput {
  trialDate: string;
  exhibits: Exhibit[];
  a: Road;
  b: Road;
  diaries: DiaryEntry[];
  briefs: { a: Brief; b: Brief } | null; // null = summary judgment (a road failed)
  judge: ((claimIds: string[], round: 1 | 2) => JudgeRuling[]) | null; // null = judge failed
  stale?: Set<string>; // exhibits that changed overnight
}

export interface Hearing {
  verdict: Verdict;
  flags: Map<string, DiaryFlag[]>;
  sentToJudge: string[];
}

export function hold(input: HearingInput): Hearing {
  const { trialDate, exhibits, a, b, diaries } = input;
  const known = knownNumbers(exhibits, [a, b]);
  const flags = new Map(diaries.map((d) => [d.id, diaryFlags(d, trialDate, exhibits, known, input.stale)]));

  if (!input.briefs) {
    const scores = {
      A: scoreRoad(trialDate, exhibits, a, b, null, []),
      B: scoreRoad(trialDate, exhibits, b, a, null, []),
    };
    return { verdict: decide(trialDate, exhibits, a, b, scores, "summary"), flags, sentToJudge: [] };
  }

  const screened = {
    A: screenImagined(input.briefs.a, diaries, flags, known),
    B: screenImagined(input.briefs.b, diaries, flags, known),
  };
  const sent = [...screened.A.send, ...screened.B.send];
  let r1: JudgeRuling[] = [];
  let r2: JudgeRuling[] = [];
  if (input.judge && sent.length > 0) {
    r1 = input.judge(sent, 1);
    r2 = input.judge([...sent].reverse(), 2);
  }
  const imagined = (side: "A" | "B", brief: Brief): ImaginedResult[] => [
    ...(input.judge ? scoreHeard(brief, screened[side].send, diaries, r1, r2) : []),
    ...screened[side].dropped,
  ];
  const scores = {
    A: scoreRoad(trialDate, exhibits, a, b, input.briefs.a, imagined("A", input.briefs.a)),
    B: scoreRoad(trialDate, exhibits, b, a, input.briefs.b, imagined("B", input.briefs.b)),
  };
  return { verdict: decide(trialDate, exhibits, a, b, scores), flags, sentToJudge: sent };
}
