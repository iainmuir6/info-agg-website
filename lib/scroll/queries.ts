// /scroll's reads. Every function takes any Supabase client on the info_agg schema, so the server's first page
// (lib/scroll/load.ts, cookie client) and the browser's later pages (components/scroll/scroll-deck.tsx) run the same
// code. No `server-only` here for that reason.
//
// Every category reads inside a fixed time window measured from `anchor` (the server's clock at page load, reused by
// every later page so the windows do not shift mid-session). The windows are what make "All Caught Up" reachable:
// sports_scores is never pruned and news is kept 30 days. They are tunable here.
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { SupabaseClient } from "@supabase/supabase-js";
import { LEAGUES } from "@/lib/leagues";
import { VIDEO_FRESH_H } from "@/lib/media-format";
import { latestPerDay } from "@/lib/quotes";
import {
  fromFavoriteLists,
  marketStoryItem,
  orderGames,
  podcastItem,
  safeTickers,
  storyItem,
  videoItem,
  gameItem,
  type FavoriteLists,
  type MarketNewsRow,
  type NewsRow,
  type QuoteRow,
  type VideoRow,
} from "@/lib/scroll/items";
import type { PodcastEpisode } from "@/lib/scroll/episodes";
import { cursorOf, newerThan, olderThan } from "@/lib/scroll/keyset";
import { mergeHasMore, mergeReady, sourcesToFetch, type MergeSource } from "@/lib/scroll/merge";
import type { Category, Cursor, PodcastItem, ScrollItem } from "@/lib/scroll/types";
import { normalizeSportsRows, type SportsTickerItem } from "@/lib/sports-ticker";

export type Sb = SupabaseClient<any, any, any>;

/* ── Tunables ────────────────────────────────────────────────────────────── */
export const NEWS_PAGE = 20;
export const NEWS_WINDOW_H = 48;
export const GAMES_PAGE = 30;
/** The footer sports ticker's window (sportsTickerWindow). */
export const GAMES_BACK_H = 36;
export const GAMES_AHEAD_H = 24;
export const LIVE_LOOKBACK_H = 8;
export const MARKET_NEWS_PAGE = 15;
export const MARKET_NEWS_WINDOW_H = 48;
export const VIDEO_PAGE = 20;
/** Quote rows fetched for a sparkline; latestPerDay then keeps one per day and the last SPARK_DAYS are drawn. */
export const SPARK_QUOTES = 60;
export const SPARK_DAYS = 30;
/** Cover width for podcast cards (Spotify serves 64, 300 and 640). */
export const PODCAST_COVER_MIN = 300;

export const shift = (anchor: string, hours: number) => new Date(Date.parse(anchor) + hours * 3600_000).toISOString();

/** Throws the PostgREST error so the deck can show the category's ErrorCard. */
function rows<T>(res: { data: unknown; error: { message: string } | null }): T[] {
  if (res.error) throw new Error(res.error.message);
  return (res.data ?? []) as T[];
}

/* ── Paging state, one per category ──────────────────────────────────────── */

export type MarketSourceKey = "market" | "company";
export type PagedMarketRow = MarketNewsRow & { source_kind: MarketSourceKey };

export type Pagers = {
  news: { cursor: Cursor; done: boolean };
  games: { recent: Cursor; recentDone: boolean; upcoming: Cursor; upcomingDone: boolean; shown: string[] };
  markets: {
    sources: Record<MarketSourceKey, MergeSource<PagedMarketRow>>;
    cursors: Record<MarketSourceKey, Cursor>;
    shownUrls: string[];
  };
  media: { cursor: Cursor; done: boolean; shownVideos: string[] };
  almanac: null;
};

/** What every later page needs to know about the session. */
export type PageContext = { anchor: string; favorites: FavoriteLists; coreAndFavTickers: string[] };

export type Page<C extends Category> = { items: ScrollItem[]; hasMore: boolean; pager: Pagers[C] };

/* ── News ────────────────────────────────────────────────────────────────── */

export async function fetchNewsPage(sb: Sb, anchor: string, cursor: Cursor) {
  let q = sb
    .from("news_articles")
    .select("id, source, section, title, abstract, url, image_url, published_at")
    .not("published_at", "is", null)
    .gte("published_at", shift(anchor, -NEWS_WINDOW_H))
    .lte("published_at", anchor);
  if (cursor) q = q.or(olderThan("published_at", cursor));
  const data = rows<NewsRow>(await q.order("published_at", { ascending: false }).order("id", { ascending: false }).limit(NEWS_PAGE));
  return { items: data.map(storyItem), cursor: cursorOf(data, "published_at") ?? cursor, done: data.length < NEWS_PAGE };
}

/* ── Games ───────────────────────────────────────────────────────────────── */

const GAME_SELECT =
  "id, event_id, home_team, away_team, home_abbrev, away_abbrev, home_logo, away_logo, home_score, away_score, status, status_detail, game_date, leagues!inner(league, is_active)";

type GameRow = { id: string; game_date: string };

/** College leagues reach the deck only through a favorite team's games (Iain, 2026-12-09: "College: favorites only"); a big
 *  college day is 100+ games. */
export const FAVORITES_ONLY_LEAGUES = LEAGUES.filter((l) => l.slug.includes("college")).map((l) => l.slug);

const leagueGames = (sb: Sb) => sb.from("sports_scores").select(GAME_SELECT).eq("leagues.is_active", true);
/** Every league's games but the favorites-only ones (fetchFavoriteGames reads those for a favorite team). */
const gamesQuery = (sb: Sb) => leagueGames(sb).not("leagues.league", "in", `(${FAVORITES_ONLY_LEAGUES.join(",")})`);

/** Normalised games plus each one's raw start, by id. */
function normalizeGames(data: GameRow[]) {
  const dates = new Map(data.map((r) => [r.id, r.game_date]));
  return { games: normalizeSportsRows(data), dates };
}

export async function fetchLiveGames(sb: Sb, anchor: string) {
  const data = rows<GameRow>(
    await gamesQuery(sb)
      .gte("game_date", shift(anchor, -LIVE_LOOKBACK_H))
      .lte("game_date", anchor)
      .not("status", "ilike", "%final%")
      .order("game_date", { ascending: false })
      .limit(100),
  );
  const n = normalizeGames(data);
  return { games: n.games.filter((g) => g.state === "live"), dates: n.dates };
}

/** Favorite teams' games anywhere in the window. Filtered by team in JS: names carry periods, ampersands and
 *  parentheses, which a PostgREST `or` string would have to escape. */
export async function fetchFavoriteGames(sb: Sb, anchor: string, favorites: FavoriteLists) {
  const leagues = [...new Set(favorites.teams.map((k) => k.split("|")[0]).filter(Boolean))];
  if (leagues.length === 0) return { games: [] as SportsTickerItem[], dates: new Map<string, string>() };
  const ids = rows<{ id: string }>(await sb.from("leagues").select("id, league").in("league", leagues)).map((r) => r.id);
  if (ids.length === 0) return { games: [] as SportsTickerItem[], dates: new Map<string, string>() };
  const data = rows<GameRow>(
    await leagueGames(sb)
      .in("league_id", ids)
      .gte("game_date", shift(anchor, -GAMES_BACK_H))
      .lte("game_date", shift(anchor, GAMES_AHEAD_H))
      .order("game_date", { ascending: true })
      .limit(300),
  );
  return normalizeGames(data);
}

export async function fetchRecentGames(sb: Sb, anchor: string, cursor: Cursor) {
  let q = gamesQuery(sb).gte("game_date", shift(anchor, -GAMES_BACK_H)).lte("game_date", anchor);
  if (cursor) q = q.or(olderThan("game_date", cursor));
  const data = rows<GameRow>(await q.order("game_date", { ascending: false }).order("id", { ascending: false }).limit(GAMES_PAGE));
  return { ...normalizeGames(data), cursor: cursorOf(data, "game_date") ?? cursor, done: data.length < GAMES_PAGE };
}

export async function fetchUpcomingGames(sb: Sb, anchor: string, cursor: Cursor) {
  let q = gamesQuery(sb).gt("game_date", anchor).lte("game_date", shift(anchor, GAMES_AHEAD_H));
  if (cursor) q = q.or(newerThan("game_date", cursor));
  const data = rows<GameRow>(await q.order("game_date", { ascending: true }).order("id", { ascending: true }).limit(GAMES_PAGE));
  return { ...normalizeGames(data), cursor: cursorOf(data, "game_date") ?? cursor, done: data.length < GAMES_PAGE };
}

/** Turns ordered games into cards, each with its raw start time. */
/** A side ESPN hasn't named yet ("TBD", "TBA", blank). */
const unnamed = (s: { name: string; abbr: string }) => /^(tbd|tba|)$/i.test(s.name.trim()) || /^(tbd|tba)$/i.test(s.abbr.trim());
export const isPlaceholder = (g: SportsTickerItem) => unnamed(g.home) || unnamed(g.away);

export function gameCards(games: SportsTickerItem[], dates: Map<string, string>, favorites: FavoriteLists): ScrollItem[] {
  const f = fromFavoriteLists(favorites);
  // A placeholder fixture (a bracket slot ESPN lists as TBD vs TBD at midnight) says nothing yet (Iain, 2026-12-09).
  return games.filter((g) => !isPlaceholder(g)).map((g) => gameItem(g, dates.get(g.id) ?? new Date(g.at).toISOString(), f));
}

/* ── Markets ─────────────────────────────────────────────────────────────── */

export async function fetchQuotes(sb: Sb, favTickers: string[]) {
  const favs = safeTickers(favTickers);
  let q = sb
    .from("stocks")
    .select("id, ticker, name, asset_type, stock_quotes!inner(current_price, change_amount, percent_change, quote_timestamp)")
    .eq("is_active", true);
  q = favs.length > 0 ? q.or(`is_core.eq.true,ticker.in.(${favs.join(",")})`) : q.eq("is_core", true);
  return rows<QuoteRow>(
    await q
      .order("quote_timestamp", { ascending: false, referencedTable: "stock_quotes" })
      .limit(1, { referencedTable: "stock_quotes" }),
  );
}

const COMPANY_SELECT = "id, headline, summary, url, image_url, source, published_at, related_tickers";

export async function fetchFavoriteCompanyNews(sb: Sb, anchor: string, favTickers: string[]) {
  const favs = safeTickers(favTickers);
  if (favs.length === 0) return [] as MarketNewsRow[];
  return rows<MarketNewsRow>(
    await sb
      .from("company_news")
      .select(COMPANY_SELECT)
      .overlaps("related_tickers", favs)
      .not("published_at", "is", null)
      .gte("published_at", shift(anchor, -MARKET_NEWS_WINDOW_H))
      .lte("published_at", anchor)
      .order("published_at", { ascending: false })
      .limit(20),
  );
}

async function fetchMarketSource(sb: Sb, key: MarketSourceKey, ctx: PageContext, cursor: Cursor) {
  // Company news only for favorite stocks (Iain, 2026-12-09); every core ticker's was ~1,070 stories in 48h.
  const tickers = safeTickers(ctx.favorites.tickers);
  if (key === "company" && tickers.length === 0) return { rows: [] as PagedMarketRow[], cursor, done: true };
  let q =
    key === "market"
      ? sb.from("market_news").select("id, category, headline, summary, url, image_url, source, published_at")
      : sb.from("company_news").select(COMPANY_SELECT).overlaps("related_tickers", tickers);
  q = q
    .not("published_at", "is", null)
    .gte("published_at", shift(ctx.anchor, -MARKET_NEWS_WINDOW_H))
    .lte("published_at", ctx.anchor);
  if (cursor) q = q.or(olderThan("published_at", cursor));
  const data = rows<MarketNewsRow>(
    await q.order("published_at", { ascending: false }).order("id", { ascending: false }).limit(MARKET_NEWS_PAGE),
  );
  return {
    rows: data.map((r) => ({ ...r, source_kind: key })),
    cursor: cursorOf(data, "published_at") ?? cursor,
    done: data.length < MARKET_NEWS_PAGE,
  };
}

/** One step of the merged Markets news: fetch the source(s) holding the merge back, then emit what is safe. */
export async function fetchMarketNewsPage(sb: Sb, ctx: PageContext, pager: Pagers["markets"]): Promise<Page<"markets">> {
  const keys = sourcesToFetch(pager.sources);
  const fetched = await Promise.all(keys.map((k) => fetchMarketSource(sb, k, ctx, pager.cursors[k])));
  const sources = { ...pager.sources };
  const cursors = { ...pager.cursors };
  keys.forEach((k, i) => {
    const r = fetched[i];
    sources[k] = { buffer: [...sources[k].buffer, ...r.rows], done: r.done, cursorTs: r.cursor?.ts ?? null };
    cursors[k] = r.cursor;
  });
  const merged = mergeReady(sources, new Set(pager.shownUrls));
  const f = fromFavoriteLists(ctx.favorites);
  return {
    items: merged.emit.map((r) => marketStoryItem(r, r.source_kind, f)),
    hasMore: mergeHasMore(merged.sources),
    pager: { sources: merged.sources, cursors, shownUrls: [...merged.shownUrls] },
  };
}

/** One point of a quote card's price chart: the quote's raw timestamp and its price. */
export type SparkPoint = { t: string; v: number };

/** A sparkline's points: the last SPARK_DAYS trading days, one close per Eastern day, oldest first, each with its
 *  timestamp (the chart's hover shows the date). */
export async function fetchSparkline(sb: Sb, stockId: string): Promise<SparkPoint[]> {
  const data = rows<{ current_price: number | string | null; quote_timestamp: string }>(
    await sb
      .from("stock_quotes")
      .select("current_price, quote_timestamp")
      .eq("stock_id", stockId)
      .order("quote_timestamp", { ascending: false })
      .limit(SPARK_QUOTES),
  );
  return latestPerDay(data.slice().reverse())
    .slice(-SPARK_DAYS)
    .map((r) => ({ t: r.quote_timestamp, v: Number(r.current_price) }))
    .filter((p) => Number.isFinite(p.v));
}

/* ── Media ───────────────────────────────────────────────────────────────── */

export async function fetchFavoritePodcasts(sb: Sb, userId: string) {
  return rows<{ show_id: string; name: string; image_url: string | null }>(
    await sb
      .from("watchlist_podcasts")
      .select("show_id, name, image_url")
      .eq("user_id", userId)
      .order("added_at", { ascending: true }),
  );
}

export async function fetchVideosPage(sb: Sb, anchor: string, cursor: Cursor, shown: Set<string>) {
  let q = sb
    .from("youtube_videos")
    .select("id, video_id, title, channel_title, thumbnail_url, published_at, view_count, duration")
    .gte("fetched_at", shift(anchor, -VIDEO_FRESH_H))
    .not("published_at", "is", null);
  if (cursor) q = q.or(olderThan("published_at", cursor));
  const data = rows<VideoRow>(await q.order("published_at", { ascending: false }).order("id", { ascending: false }).limit(VIDEO_PAGE));
  // The table's unique key is (video_id, region_code): one video can come back once per region.
  const fresh = data.filter((r) => (shown.has(r.video_id) ? false : (shown.add(r.video_id), true)));
  return { items: fresh.map(videoItem), cursor: cursorOf(data, "published_at") ?? cursor, done: data.length < VIDEO_PAGE };
}

/** The curated shows: placed on the first page after the favorite podcasts and before every video (lib/scroll/load.ts). */
export function curatedPodcasts(
  curated: { showId: string; name: string; imageUrl: string | null }[],
  episodes: Record<string, PodcastEpisode | null> = {},
): PodcastItem[] {
  return curated.map((p) => podcastItem(p, false, episodes[p.showId] ?? null));
}

/* ── The next page of any category (the browser's later pages) ───────────── */

export async function fetchNextPage<C extends Category>(sb: Sb, cat: C, pager: Pagers[C], ctx: PageContext): Promise<Page<C>> {
  switch (cat) {
    case "news": {
      const p = pager as Pagers["news"];
      const r = await fetchNewsPage(sb, ctx.anchor, p.cursor);
      return { items: r.items, hasMore: !r.done, pager: { cursor: r.cursor, done: r.done } } as Page<C>;
    }
    case "games": {
      const p = pager as Pagers["games"];
      const shown = new Set(p.shown);
      const f = fromFavoriteLists(ctx.favorites);
      const anchorMs = Date.parse(ctx.anchor);
      if (!p.recentDone) {
        const r = await fetchRecentGames(sb, ctx.anchor, p.recent);
        const games = orderGames({ recent: r.games }, f, anchorMs, shown);
        const next = { ...p, recent: r.cursor, recentDone: r.done, shown: [...shown] };
        return { items: gameCards(games, r.dates, ctx.favorites), hasMore: !(r.done && p.upcomingDone), pager: next } as Page<C>;
      }
      const r = await fetchUpcomingGames(sb, ctx.anchor, p.upcoming);
      const games = orderGames({ upcoming: r.games }, f, anchorMs, shown);
      const next = { ...p, upcoming: r.cursor, upcomingDone: r.done, shown: [...shown] };
      return { items: gameCards(games, r.dates, ctx.favorites), hasMore: !r.done, pager: next } as Page<C>;
    }
    case "markets":
      return (await fetchMarketNewsPage(sb, ctx, pager as Pagers["markets"])) as Page<C>;
    case "media": {
      const p = pager as Pagers["media"];
      const shown = new Set(p.shownVideos);
      const r = await fetchVideosPage(sb, ctx.anchor, p.cursor, shown);
      return {
        items: r.items,
        hasMore: !r.done,
        pager: { ...p, cursor: r.cursor, done: r.done, shownVideos: [...shown] },
      } as Page<C>;
    }
    default:
      return { items: [], hasMore: false, pager } as Page<C>;
  }
}
