// /scroll's seen state: which cards this device has had on screen, per signed-in user, in localStorage (no database).
// Pure: parse, prune, serialise and the item-key builders. The deck owns the storage calls and wraps each in
// try/catch, so private mode or a full quota falls back to memory and never throws.
import { easternDayKey } from "@/lib/format-date";
import type { Category } from "@/lib/scroll/types";
import type { GameState } from "@/lib/sports-status";

export type SeenMap = Record<string, number>;

export const SEEN_VERSION = 1;
/** Signed out, the device keeps one guest record. */
export const seenStorageKey = (userId: string | null) => `info-agg:scroll:seen:v${SEEN_VERSION}:${userId ?? "guest"}`;
export const SESSION_STORAGE_KEY = "info-agg:scroll:session:v1";

/** Entries older than this come back as unseen (static cards like podcasts return every two weeks). */
export const SEEN_MAX_AGE_MS = 14 * 24 * 3600 * 1000;
/** The newest this many are kept, so the stored value stays small. */
export const SEEN_CAP = 4000;

export function parseSeen(raw: string | null | undefined): SeenMap {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    if (!v || typeof v !== "object") return {};
    const o = v as { v?: unknown; seen?: unknown };
    if (o.v !== SEEN_VERSION || !o.seen || typeof o.seen !== "object") return {};
    const out: SeenMap = {};
    for (const [k, t] of Object.entries(o.seen as Record<string, unknown>)) {
      if (typeof t === "number" && Number.isFinite(t)) out[k] = t;
    }
    return out;
  } catch {
    return {};
  }
}

export function pruneSeen(map: SeenMap, now: number): SeenMap {
  const fresh = Object.entries(map).filter(([, t]) => now - t <= SEEN_MAX_AGE_MS);
  fresh.sort((a, b) => b[1] - a[1]);
  return Object.fromEntries(fresh.slice(0, SEEN_CAP));
}

export function serializeSeen(map: SeenMap): string {
  return JSON.stringify({ v: SEEN_VERSION, seen: map });
}

/** The tab's session: when it began (the session filter's line), where the reader was (restored on Back), and whether
 *  that was All Caught Up. */
export type ScrollSession = { startedAt: number; cat: Category; key: string | null; caughtUp: boolean };

export function parseSession(raw: string | null | undefined): ScrollSession | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<ScrollSession>;
    if (typeof v?.startedAt !== "number" || typeof v.cat !== "string") return null;
    return {
      startedAt: v.startedAt,
      cat: v.cat as Category,
      key: typeof v.key === "string" ? v.key : null,
      caughtUp: v.caughtUp === true,
    };
  } catch {
    return null;
  }
}

/** The session a deck opens with: the tab's own, or a new one on a first visit and after All Caught Up. That one is over:
 *  kept, it would hold on to every card already seen and open among them instead of on what is new. */
export function openSession(saved: ScrollSession | null, now: number): { session: ScrollSession; returning: boolean } {
  return saved && !saved.caughtUp
    ? { session: saved, returning: true }
    : { session: { startedAt: now, cat: "news", key: null, caughtUp: false }, returning: false };
}

/** Items seen this session stay (going back still works); items seen on an earlier visit drop. */
export function keepForSession(key: string, seen: SeenMap, sessionStart: number): boolean {
  const t = seen[key];
  return t === undefined || t >= sessionStart;
}

/** How many entries were seen on the Eastern day of `now`. */
export function seenToday(map: SeenMap, now: number): number {
  const today = easternDayKey(new Date(now));
  return Object.values(map).filter((t) => easternDayKey(new Date(t)) === today).length;
}

/** djb2: a short, stable string hash for keys built from free text (facts). */
export function djb2(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

const GAME_STATE_KEY: Record<GameState, string> = {
  scheduled: "pre",
  live: "live",
  final: "final",
  postponed: "ppd",
  canceled: "canc",
};

/** One builder per card kind. A game's key carries its state, so a game seen upcoming comes back once it is live, and
 *  again when final; a quote's carries its Eastern day, so each trading day's price is new. */
export const seenKey = {
  story: (id: string) => `news:${id}`,
  game: (id: string, state: GameState) => `game:${id}:${GAME_STATE_KEY[state]}`,
  quote: (ticker: string, quoteTimestamp: string) => `quote:${ticker.toUpperCase()}:${easternDayKey(quoteTimestamp)}`,
  /** The Indices card: once per trading day (the Eastern day of its newest quote). */
  indices: (quoteTimestamp: string) => `indices:${easternDayKey(quoteTimestamp)}`,
  marketStory: (source: "market" | "company", id: string) => `${source === "market" ? "mnews" : "cnews"}:${id}`,
  video: (videoId: string) => `video:${videoId}`,
  /** With the latest episode's id, so a new episode brings the card back. */
  podcast: (showId: string, episodeId?: string | null) => (episodeId ? `podcast:${showId}:${episodeId}` : `podcast:${showId}`),
  weather: (city: string, fetchedAt: string) => `weather:${city}:${easternDayKey(fetchedAt)}`,
  /** The reader's own "My Location" card: once per Eastern day, wherever they are. */
  weatherLocal: (fetchedAt: string) => `weather:local:${easternDayKey(fetchedAt)}`,
  holidays: (firstDate: string) => `holidays:${firstDate}`,
  country: (cca2: string, today: string | Date) => `country:${cca2}:${easternDayKey(today)}`,
  word: (title: string) => `word:${title}`,
  onthisday: (day: string | Date) => `onthisday:${easternDayKey(day)}`,
  wikipedia: (title: string) => `wiki:${title}`,
  fact: (text: string) => `fact:${djb2(text)}`,
};
