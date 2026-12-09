// A podcast card's latest episode (Iain, 2026-12-09): shaping Spotify's /v1/shows/{id}/episodes reply, and the labels
// the card prints. Pure and client-safe; the fetch is server-side in lib/spotify-search.ts (getLatestEpisodes).

export type PodcastEpisode = {
  id: string;
  title: string;
  /** Spotify's open link for the episode: where the card goes. */
  url: string;
  /** "2026-12-08"; Spotify gives month or year precision for some old shows ("2019-04", "2019"). */
  releaseDate: string | null;
  durationMs: number | null;
  /** Plain text, whitespace collapsed. */
  description: string | null;
};

type RawEpisode = {
  id?: unknown;
  name?: unknown;
  description?: unknown;
  html_description?: unknown;
  release_date?: unknown;
  duration_ms?: unknown;
  external_urls?: { spotify?: unknown } | null;
} | null;

const str = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v : null);

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };

/** HTML to one line of plain text: tags out, common entities decoded, whitespace collapsed. */
export function stripHtml(html: string | null | undefined): string | null {
  if (!html) return null;
  const text = html
    .replace(/<(br|\/p|\/div|\/li)\b[^>]*>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      const k = e.toLowerCase();
      if (k in ENTITIES) return ENTITIES[k];
      if (k.startsWith("#x")) return String.fromCodePoint(parseInt(k.slice(2), 16));
      if (k.startsWith("#")) return String.fromCodePoint(Number(k.slice(1)));
      return m;
    })
    .replace(/\s+/g, " ")
    .trim();
  return text || null;
}

/** The first item of an /episodes reply as a PodcastEpisode, or null when it is missing or has no id or link. */
export function shapeEpisode(reply: unknown): PodcastEpisode | null {
  const items = (reply as { items?: RawEpisode[] } | null)?.items;
  const e = Array.isArray(items) ? items.find((x) => x && typeof x === "object") : null;
  if (!e) return null;
  const id = str(e.id);
  const url = str(e.external_urls?.spotify);
  if (!id || !url || !/^https:\/\/open\.spotify\.com\//.test(url)) return null;
  const ms = typeof e.duration_ms === "number" && Number.isFinite(e.duration_ms) && e.duration_ms > 0 ? e.duration_ms : null;
  return {
    id,
    title: str(e.name) ?? "Latest Episode",
    url,
    releaseDate: str(e.release_date),
    durationMs: ms,
    description: stripHtml(str(e.description) ?? str(e.html_description)),
  };
}

/** "1h 12m", "45m", "1h"; null for no duration. */
export function episodeDuration(ms: number | null): string | null {
  if (ms == null || ms <= 0) return null;
  const total = Math.max(1, Math.round(ms / 60_000));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** How long ago an episode came out, seen from the Eastern day `todayKey`: "New" the same day, "Yesterday", "3 Days
 *  Ago" up to two weeks, then the date ("Nov 2", with the year when it is not this one). Null without a day-precise date. */
export function episodeAge(releaseDate: string | null, todayKey: string): string | null {
  if (!releaseDate || !/^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) return null;
  const days = Math.round((Date.parse(`${todayKey}T00:00:00Z`) - Date.parse(`${releaseDate}T00:00:00Z`)) / 86_400_000);
  if (!Number.isFinite(days)) return null;
  if (days <= 0) return "New";
  if (days === 1) return "Yesterday";
  if (days <= 14) return `${days} Days Ago`;
  const d = new Date(`${releaseDate}T12:00:00Z`);
  const sameYear = releaseDate.slice(0, 4) === todayKey.slice(0, 4);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" });
}
