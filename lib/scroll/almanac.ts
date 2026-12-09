// Small pure helpers for /scroll's Almanac cards (components/scroll/scroll-cards.tsx). Client-safe and tested.

/** "2026-12-25" seen from the Eastern day "2026-12-09": "In 16 Days"; the day itself "Today", the next "Tomorrow".
 *  Null for a date already past or not a date. */
export function countdownLabel(date: string, todayKey: string): string | null {
  const a = Date.parse(`${todayKey}T00:00:00Z`);
  const b = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const days = Math.round((b - a) / 86_400_000);
  if (days < 0) return null;
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return `In ${days} Days`;
}

/** Visual Crossing's local "06:41:00" as "6:41 AM". Null when it is not a clock time. */
export function clockLabel(hms: string | null | undefined): string | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(hms ?? "");
  if (!m) return null;
  const h = Number(m[1]);
  if (h > 23) return null;
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

/** Where a day's low and high sit on the week's range, as fractions 0..1 for the forecast bars. */
export function rangeBar(low: number | null, high: number | null, min: number, max: number): { from: number; to: number } | null {
  if (low == null || high == null || !(max > min)) return null;
  const f = (v: number) => Math.min(1, Math.max(0, (v - min) / (max - min)));
  return { from: f(Math.min(low, high)), to: f(Math.max(low, high)) };
}
