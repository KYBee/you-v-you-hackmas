// Shape checks for model answers beyond the JSON schema (brief §6-4, §7-4).

import type { DiaryEntry, RoadId } from "../court/types.ts";

export function toDiary(side: RoadId, data: any): DiaryEntry[] {
  const moments = data?.moments;
  if (!Array.isArray(moments) || moments.length !== 3) throw new Error("diary: need exactly 3 moments");
  let last = -1;
  return moments.map((m: any, i: number) => {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(m?.time))) throw new Error("diary: time must be HH:MM");
    if (typeof m.text !== "string" || !m.text.trim()) throw new Error("diary: empty text");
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

/**
 * The three-sentence reason (§7-4) is thrown away when it adds numbers the verdict
 * facts don't have, does not name the winner first, or says the loser wins.
 */
export function reasonsOk(sentences: string[], facts: string, winner: string | null = null, loser: string | null = null): boolean {
  if (!Array.isArray(sentences) || sentences.length !== 3 || sentences.some((s) => typeof s !== "string" || !s.trim())) return false;
  const known = new Set((facts.match(/\d+/g) ?? []).map((n) => String(Number(n))));
  if (!sentences.every((s) => (s.match(/\d+/g) ?? []).every((n) => known.has(String(Number(n)))))) return false;
  const text = sentences.join(" ").toLowerCase();
  if (winner && !sentences[0].toLowerCase().includes(winner.toLowerCase())) return false;
  if (loser) {
    const re = (x: string) => x.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Take the winner's name out first, so a loser named "Gym" is not found inside "Morning Gym wins".
    const inside = winner && winner.toLowerCase().includes(loser.toLowerCase());
    const rest = inside ? text.replace(new RegExp(re(winner), "g"), " ") : text;
    if (new RegExp(`${re(loser)}\\s+(wins|won|is chosen|gets the slot)`).test(rest)) return false;
  }
  return true;
}
