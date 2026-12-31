/** How long a trending video stays listed after a sync last saw it trending. */
export const VIDEO_FRESH_H = 48;

export const hoursAgo = (hours: number): string => new Date(Date.now() - hours * 3_600_000).toISOString();

/** 1234567 → "1.2M". Null stays null so callers can drop the label. */
export function formatViews(n: number | null | undefined): string | null {
  if (n == null) return null;
  // Each step starts where the one below would round up to 1000.0.
  if (n >= 999_950_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 999_950) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toString();
}

/** ISO-8601 duration (PT1H2M3S) → "1:02:03"; "PT4M5S" → "4:05". Anything else is null. */
export function formatDuration(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return null;
  const [h, mi, s] = [m[1] ? +m[1] : 0, m[2] ? +m[2] : 0, m[3] ? +m[3] : 0];
  const pad = (n: number) => n.toString().padStart(2, "0");
  return h > 0 ? `${h}:${pad(mi)}:${pad(s)}` : `${mi}:${pad(s)}`;
}
