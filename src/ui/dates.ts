// How dates look on the verdict page. Display only: stored records keep YYYY-MM-DD.

const label = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

/** "2026-12-29" → "Tue, Dec 29". Anything that is not a real date comes back unchanged. */
export function dayLabel(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return date;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === date ? label.format(d) : date;
}

/** Every YYYY-MM-DD inside a stored sentence, shown as a day label. The other words stay as saved. */
export function withDayLabels(text: string): string {
  return text.replace(/(?<![\d-])\d{4}-\d{2}-\d{2}(?![\d-])/g, dayLabel);
}
