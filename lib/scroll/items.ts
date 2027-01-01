// Row → card normalisers for /scroll, the favorites-first ordering inside each category, and where each card links.
// Pure and client-safe: the server's first page and the browser's later pages run the same code.
import { favoritesFirst, gameIsFavorite, teamIsFavorite, type Favorites } from "@/lib/favorites";
import { leagueBySlug } from "@/lib/leagues";
import type { MiscContent } from "@/lib/misc-content";
import type { PodcastEpisode } from "@/lib/scroll/episodes";
import type { LocalWeather } from "@/lib/weather-local";
import { seenKey } from "@/lib/scroll/seen";
import type {
  AlmanacItem,
  GameItem,
  IndexBox,
  IndicesItem,
  MarketStoryItem,
  PodcastItem,
  QuoteItem,
  ScrollItem,
  StoryItem,
  VideoItem,
} from "@/lib/scroll/types";
import type { SportsTickerItem } from "@/lib/sports-ticker";

/* ── Favorites over the wire ─────────────────────────────────────────────── */

/** Favorites as plain arrays, so the server can hand them to the client deck. */
export type FavoriteLists = { teams: string[]; tickers: string[] };

export const toFavoriteLists = (f: Favorites): FavoriteLists => ({ teams: [...f.teams], tickers: [...f.tickers] });
export const fromFavoriteLists = (f: FavoriteLists): Favorites => ({ teams: new Set(f.teams), tickers: new Set(f.tickers) });

/* ── News ────────────────────────────────────────────────────────────────── */

export type NewsRow = {
  id: string;
  source: string;
  section: string | null;
  title: string;
  abstract: string | null;
  url: string;
  image_url: string | null;
  published_at: string;
};

export function storyItem(r: NewsRow): StoryItem {
  return {
    kind: "story",
    key: seenKey.story(r.id),
    category: "news",
    favorite: false,
    href: r.url,
    external: true,
    id: r.id,
    source: r.source,
    section: r.section,
    title: r.title,
    abstract: r.abstract,
    imageUrl: r.image_url,
    publishedAt: r.published_at,
    url: r.url,
  };
}

/* ── Games ───────────────────────────────────────────────────────────────── */

const sideIsFavorite = (f: Favorites, g: SportsTickerItem, side: "home" | "away") =>
  teamIsFavorite(f, g.leagueSlug, g[side].name);

/** The favorite side's team page; else the league page when the league is one the site has; else no link. */
export function gameHref(g: SportsTickerItem, f: Favorites): string | null {
  for (const side of ["away", "home"] as const) {
    if (sideIsFavorite(f, g, side) && g[side].abbr) return `/${g.leagueSlug}/${g[side].abbr}`;
  }
  return leagueBySlug(g.leagueSlug) ? `/${g.leagueSlug}` : null;
}

export function isFavoriteGame(g: SportsTickerItem, f: Favorites): boolean {
  return gameIsFavorite(f, g.leagueSlug, { home_team: g.home.name, away_team: g.away.name });
}

export function gameItem(g: SportsTickerItem, gameDate: string, f: Favorites): GameItem {
  return {
    kind: "game",
    key: seenKey.game(g.id, g.state),
    category: "games",
    favorite: isFavoriteGame(g, f),
    href: gameHref(g, f),
    external: false,
    id: g.id,
    game: g,
    gameDate,
    eventId: g.eventId && /^\d+$/.test(g.eventId) ? g.eventId : null,
  };
}

export type GameBands = {
  /** Non-final games from the last few hours; only those that normalise to live are kept. */
  live?: SportsTickerItem[];
  /** Games of favorite teams anywhere in the window. */
  favorites?: SportsTickerItem[];
  /** Started within the window, newest first (a keyset page). */
  recent?: SportsTickerItem[];
  /** Starting later within the window, soonest first (a keyset page). */
  upcoming?: SportsTickerItem[];
};

/**
 * The Games order: [live: favorites first, then latest start] → [favorite non-live: recent newest first, then upcoming
 * soonest first] → [recent band, newest first] → [upcoming band, soonest first]. Each game shows once: `shown` holds
 * the ids already placed (also on later pages, so a game hoisted into a favorite band is skipped when its page comes).
 */
export function orderGames(
  bands: GameBands,
  f: Favorites,
  anchorMs: number,
  shown: Set<string> = new Set(),
): SportsTickerItem[] {
  const live = (bands.live ?? []).filter((g) => g.state === "live").sort((a, b) => b.at - a.at);
  const favNonLive = (bands.favorites ?? []).filter((g) => g.state !== "live" && isFavoriteGame(g, f));
  const favRecent = favNonLive.filter((g) => g.at <= anchorMs).sort((a, b) => b.at - a.at);
  const favUpcoming = favNonLive.filter((g) => g.at > anchorMs).sort((a, b) => a.at - b.at);
  const ordered = [
    ...favoritesFirst(live, (g) => isFavoriteGame(g, f)),
    ...favRecent,
    ...favUpcoming,
    ...[...(bands.recent ?? [])].sort((a, b) => b.at - a.at),
    ...[...(bands.upcoming ?? [])].sort((a, b) => a.at - b.at),
  ];
  const out: SportsTickerItem[] = [];
  for (const g of ordered) {
    if (shown.has(g.id)) continue;
    shown.add(g.id);
    out.push(g);
  }
  return out;
}

/* ── Markets ─────────────────────────────────────────────────────────────── */

export type QuoteRow = {
  id: string;
  ticker: string;
  name: string | null;
  asset_type: string;
  stock_quotes: { current_price: number | string | null; change_amount: number | string | null; percent_change: number | string | null; quote_timestamp: string }[];
};

const num = (v: number | string | null | undefined) => {
  if (v == null) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

export function quoteItem(r: QuoteRow, f: Favorites): QuoteItem | null {
  const q = r.stock_quotes?.[0];
  if (!q) return null;
  const ticker = r.ticker.toUpperCase();
  return {
    kind: "quote",
    key: seenKey.quote(ticker, q.quote_timestamp),
    category: "markets",
    favorite: f.tickers.has(ticker),
    href: `/markets/${encodeURIComponent(ticker)}`,
    external: false,
    ticker,
    name: r.name,
    assetType: r.asset_type,
    stockId: r.id,
    price: num(q.current_price),
    change: num(q.change_amount),
    pct: num(q.percent_change),
    quoteTimestamp: q.quote_timestamp,
  };
}

const ASSET_ORDER = ["stock", "etf", "forex", "commodity", "crypto"];
const assetRank = (t: string) => {
  const i = ASSET_ORDER.indexOf(t);
  return i === -1 ? ASSET_ORDER.length : i;
};

/** Favorites first, then stock, ETF, FX, commodity, crypto, then ticker A to Z. */
export function orderQuotes(items: QuoteItem[]): QuoteItem[] {
  const sorted = [...items].sort(
    (a, b) => assetRank(a.assetType) - assetRank(b.assetType) || a.ticker.localeCompare(b.ticker),
  );
  return favoritesFirst(sorted, (q) => q.favorite);
}

/** The Indices card's boxes in order (Iain, 2026-12-09): core ETFs standing in for the indices they track. */
export const INDEX_TICKERS = ["SPY", "QQQ", "IWM", "VXUS"] as const;
export const INDEX_NAME: Record<(typeof INDEX_TICKERS)[number], string> = {
  SPY: "S&P 500",
  QQQ: "Nasdaq 100",
  IWM: "Russell 2000",
  VXUS: "International",
};
const isIndexTicker = (t: string): t is (typeof INDEX_TICKERS)[number] => (INDEX_TICKERS as readonly string[]).includes(t);

/** The Indices card from the quotes on hand: the index tickers present, in INDEX_TICKERS order. Null when none are.
 *  Its seen key is the Eastern day of the newest box's quote, so it counts as seen once per trading day. */
export function indicesItem(quotes: QuoteItem[]): IndicesItem | null {
  const boxes: IndexBox[] = [];
  for (const t of INDEX_TICKERS) {
    const q = quotes.find((x) => x.ticker === t);
    if (q) boxes.push({ ...q, indexName: INDEX_NAME[t] });
  }
  if (boxes.length === 0) return null;
  const newest = boxes.reduce((a, b) => (Date.parse(b.quoteTimestamp) > Date.parse(a.quoteTimestamp) ? b : a));
  return {
    kind: "indices",
    key: seenKey.indices(newest.quoteTimestamp),
    category: "markets",
    favorite: false,
    href: boxes[0].href,
    external: false,
    boxes,
  };
}

/** Splits ordered quotes into the Indices card and the individual quote cards, which then skip the index tickers. */
export function splitIndices(quotes: QuoteItem[]): { indices: IndicesItem | null; quotes: QuoteItem[] } {
  const indices = indicesItem(quotes);
  return { indices, quotes: indices ? quotes.filter((q) => !isIndexTicker(q.ticker)) : quotes };
}

/** "$123.45"; FX has no "$" and four places ("0.9231"). */
export function formatQuotePrice(price: number | null, assetType: string): string {
  if (price == null) return "—";
  if (assetType === "forex") return price.toFixed(4);
  return `$${price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "+1.23 (+0.45%)". */
export function formatQuoteChange(change: number | null, pct: number | null, assetType: string): string {
  if (change == null && pct == null) return "—";
  const sign = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "");
  const parts: string[] = [];
  if (change != null) parts.push(`${sign(change)}${Math.abs(change).toFixed(assetType === "forex" ? 4 : 2)}`);
  if (pct != null) parts.push(`(${sign(pct)}${Math.abs(pct).toFixed(2)}%)`);
  return parts.join(" ");
}

/** Only tickers that cannot break a PostgREST filter string. */
export const SAFE_TICKER = /^[A-Z0-9.=^-]+$/;
export const safeTickers = (tickers: Iterable<string>) => [...tickers].map((t) => t.toUpperCase()).filter((t) => SAFE_TICKER.test(t));

export type MarketNewsRow = {
  id: string;
  headline: string;
  summary: string | null;
  url: string;
  image_url: string | null;
  source: string | null;
  published_at: string;
  related_tickers?: string[] | null;
};

export function marketStoryItem(r: MarketNewsRow, source: "market" | "company", f: Favorites): MarketStoryItem {
  const tickers = (r.related_tickers ?? []).map((t) => t.toUpperCase());
  return {
    kind: "marketStory",
    key: seenKey.marketStory(source, r.id),
    category: "markets",
    favorite: tickers.some((t) => f.tickers.has(t)),
    href: r.url,
    external: true,
    id: r.id,
    source,
    headline: r.headline,
    summary: r.summary,
    imageUrl: r.image_url,
    outlet: r.source,
    tickers,
    publishedAt: r.published_at,
    url: r.url,
  };
}

/* ── Media ───────────────────────────────────────────────────────────────── */

export type VideoRow = {
  id: string;
  video_id: string;
  title: string;
  channel_title: string | null;
  thumbnail_url: string | null;
  published_at: string;
  view_count: number | null;
  duration: string | null;
};

export function videoItem(r: VideoRow): VideoItem {
  return {
    kind: "video",
    key: seenKey.video(r.video_id),
    category: "media",
    favorite: false,
    href: `https://www.youtube.com/watch?v=${encodeURIComponent(r.video_id)}`,
    external: true,
    id: r.id,
    videoId: r.video_id,
    title: r.title,
    channel: r.channel_title,
    thumbnailUrl: r.thumbnail_url,
    viewCount: r.view_count,
    duration: r.duration,
    publishedAt: r.published_at,
  };
}

/** A show's card. With its latest episode, the card opens that episode and its seen key carries the episode's id. */
export function podcastItem(
  p: { showId: string; name: string; imageUrl: string | null },
  favorite: boolean,
  episode: PodcastEpisode | null = null,
): PodcastItem {
  return {
    kind: "podcast",
    key: seenKey.podcast(p.showId, episode?.id),
    category: "media",
    favorite,
    href: episode?.url ?? `https://open.spotify.com/show/${encodeURIComponent(p.showId)}`,
    external: true,
    showId: p.showId,
    name: p.name,
    imageUrl: p.imageUrl,
    episode,
  };
}

/** Spotify's part of the podcast cards: covers for the curated shows (a favorite has its own) and latest episodes, by show. */
export type PodcastExtras = { images: Record<string, string>; episodes: Record<string, PodcastEpisode | null> };

/** The same cards with their covers and latest episodes; any other card passes through. */
export function withPodcastExtras(items: ScrollItem[], extras: PodcastExtras): ScrollItem[] {
  return items.map((it) =>
    it.kind === "podcast"
      ? podcastItem(
          { showId: it.showId, name: it.name, imageUrl: it.imageUrl ?? extras.images[it.showId] ?? null },
          it.favorite,
          extras.episodes[it.showId] ?? null,
        )
      : it,
  );
}

/** Media's first page: Spotify before YouTube (Iain, 2026-12-09). Favorite podcasts, then the curated shows, then the
 *  videos; later pages bring only videos, so every podcast stays ahead of them. */
export function orderMedia(favoritePodcasts: PodcastItem[], curated: PodcastItem[], videos: VideoItem[]): (PodcastItem | VideoItem)[] {
  return [...favoritesFirst([...favoritePodcasts, ...curated], (p) => p.favorite), ...videos];
}

/* ── Almanac ─────────────────────────────────────────────────────────────── */

export type AlmanacKind = "weather" | "holidays" | "country" | "word" | "onthisday" | "wikipedia" | "fact";

/** The id of a card's section on /misc. Shared with app/(public)/misc/page.tsx so the two cannot drift.
 *  "New York,NY" → "weather-new-york-ny". */
export function almanacAnchor(kind: AlmanacKind, key?: string): string {
  if (kind === "weather") {
    const slug = (key ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    return `weather-${slug}`;
  }
  return kind === "fact" ? "facts" : kind;
}

const almanac = (kind: AlmanacKind, key: string, payload: AlmanacItem["almanac"], anchorKey?: string): AlmanacItem => ({
  kind: "almanac",
  key,
  category: "almanac",
  favorite: false,
  href: `/misc#${almanacAnchor(kind, anchorKey)}`,
  external: false,
  almanac: payload,
});

/** One card per weather city, then holidays, country, word, on this day, one per Wikipedia page and one per fact: the
 *  /misc order. getMiscContent already leaves out the AI briefings ('summary') and the country rank cache. Country and
 *  On This Day are keyed by the day they were fetched for (`now` when that is unknown): between midnight and the next sync
 *  they are still yesterday's, and seeing them must not count as having seen today's. */
export function almanacItems(misc: MiscContent, now: Date): AlmanacItem[] {
  const out: AlmanacItem[] = [];
  for (const w of misc.weather) {
    out.push(
      almanac("weather", seenKey.weather(w.key, w.fetched_at), { type: "weather", city: w.key, data: w.payload, fetchedAt: w.fetched_at }, w.key),
    );
  }
  if (misc.holidays.length > 0) {
    out.push(almanac("holidays", seenKey.holidays(misc.holidays[0].date), { type: "holidays", holidays: misc.holidays }));
  }
  if (misc.country) {
    out.push(almanac("country", seenKey.country(misc.country.cca2 ?? misc.country.name_common ?? "", misc.countryAt ?? now), { type: "country", country: misc.country }));
  }
  if (misc.word) out.push(almanac("word", seenKey.word(misc.word.title), { type: "word", word: misc.word }));
  if (misc.onThisDay.length > 0) {
    out.push(almanac("onthisday", seenKey.onthisday(misc.onThisDayAt ?? now), { type: "onthisday", events: misc.onThisDay, fetchedAt: misc.onThisDayAt }));
  }
  for (const page of misc.wikipedia) out.push(almanac("wikipedia", seenKey.wikipedia(page.title), { type: "wikipedia", page }));
  for (const fact of misc.facts) out.push(almanac("fact", seenKey.fact(fact.text), { type: "fact", fact }));
  return out;
}

/** The id of the "My Location" weather card on /misc. */
export const LOCAL_WEATHER_ANCHOR = "weather-my-location";

/** The reader's own weather (Iain, 2026-12-09), fetched in the browser (components/use-local-weather.ts) and put first
 *  in the Almanac by the deck (`prependItem` in lib/scroll/deck.ts). Seen once per Eastern day. */
export function localWeatherItem(w: LocalWeather): AlmanacItem {
  return {
    kind: "almanac",
    key: seenKey.weatherLocal(w.fetchedAt),
    category: "almanac",
    favorite: false,
    href: `/misc#${LOCAL_WEATHER_ANCHOR}`,
    external: false,
    almanac: { type: "weather", city: w.city, data: w.data, fetchedAt: w.fetchedAt, local: true },
  };
}
