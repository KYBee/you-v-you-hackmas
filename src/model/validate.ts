// Shape checks for model answers beyond the JSON schema (brief §6-4, §7-4).

import type { DiaryEntry, RoadId } from "../court/types.ts";

export function toDiary(side: RoadId, data: any): DiaryEntry[] {
  const moments = data?.moments;
  if (!Array.isArray(moments) || moments.length !== 3) throw new Error("diary: need exactly 3 moments");
  let last = -1;
  return moments.map((m: any, i: number) => {
    const [h, min] = String(m.time).split(":").map(Number);
    const t = h * 60 + min;
    if (!(t >= last)) throw new Error("diary: times go back");
    last = t;
    if (!m.assumption || !String(m.assumption).trim()) throw new Error("diary: empty assumption");
    if (String(m.text).length > 140 || String(m.assumption).length > 60) throw new Error("diary: too long");
    return {
      id: `${side}-D${i + 1}`,
      road: side,
      time: String(m.time),
      text: String(m.text),
      exhibits: (m.exhibits ?? []).map(String),
      assumption: String(m.assumption),
    };
  });
}

/** The three-sentence reason may not add numbers that the verdict facts don't have. */
export function reasonsOk(sentences: string[], facts: string): boolean {
  if (!Array.isArray(sentences) || sentences.length !== 3) return false;
  const known = new Set((facts.match(/\d+/g) ?? []).map((n) => String(Number(n))));
  return sentences.every((s) => (s.match(/\d+/g) ?? []).every((n) => known.has(String(Number(n)))));
}
