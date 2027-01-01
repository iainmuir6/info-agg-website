import "server-only";
// /scroll's first page of every category, on the server.
//  - Signed in: read per request. The cookie client is forbidden inside unstable_cache, and the deck is the reader's own
//    (favorites lead).
//  - Signed out (Iain, 2026-12-28): one shared deck with no favorites, cached for a minute, so any number of visitors or
//    bots cost one set of reads a minute. Never older than five minutes or so, so a return after a while away always gets
//    a later deck (lib/windowed-cache.ts). A deck with a failed category is never cached. Spotify's covers and episodes
//    join it outside that cache: each has its own, and a cache read inside another is skipped, so the deck would ask
//    Spotify again every minute.
import { getFavorites } from "@/lib/favorites";
import { getMiscContent } from "@/lib/misc-content";
import { buildPodcastList, type FavoritedPodcastRow } from "@/lib/podcast-list";
import { getPodcastEpisodes } from "@/lib/podcast-episodes";
import { getPodcastImages } from "@/lib/podcast-images";
import { createStaticClient, type createClient } from "@/lib/supabase/server";
import {
  almanacItems,
  fromFavoriteLists,
  marketStoryItem,
  orderGames,
  orderMedia,
  orderQuotes,
  podcastItem,
  quoteItem,
  splitIndices,
  toFavoriteLists,
  withPodcastExtras,
  type FavoriteLists,
  type PodcastExtras,
} from "@/lib/scroll/items";
import {
  curatedPodcasts,
  fetchFavoriteCompanyNews,
  fetchFavoriteGames,
  fetchFavoritePodcasts,
  fetchLiveGames,
  fetchNewsPage,
  fetchQuotes,
  fetchRecentGames,
  fetchMarketNewsPage,
  fetchUpcomingGames,
  fetchVideosPage,
  gameCards,
  PODCAST_COVER_MIN,
  type PageContext,
  type Pagers,
} from "@/lib/scroll/queries";
import { type Category, type CategoryList, type Lists, type QuoteItem, type ScrollItem } from "@/lib/scroll/types";
import { windowedCache } from "@/lib/windowed-cache";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export type InitialDeck = {
  anchor: string;
  lists: Lists;
  pagers: Pagers;
  favorites: FavoriteLists;
  coreAndFavTickers: string[];
};

const ok = (items: ScrollItem[], hasMore: boolean): CategoryList => ({ items, hasMore, status: "idle" });
const failed: CategoryList = { items: [], hasMore: false, status: "error" };

/** One category's first page; a failure becomes that category's ErrorCard and never fails the page. */
async function guard<T>(cat: Category, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (e) {
    console.error(`[scroll] ${cat} first page failed:`, e);
    return null;
  }
}

/** The podcast cards' covers and latest episodes (the favorites, then the curated shows); a failure leaves every card on
 *  its plain show. */
async function podcastExtras(favorites: FavoritedPodcastRow[]): Promise<PodcastExtras> {
  const curated = buildPodcastList(favorites).filter((p) => !p.favorited).map((p) => p.showId);
  const [images, episodes] = await Promise.all([
    getPodcastImages(curated, PODCAST_COVER_MIN).catch(() => ({})),
    getPodcastEpisodes([...favorites.map((r) => r.show_id), ...curated]).catch(() => ({})),
  ]);
  return { images, episodes };
}
const NO_EXTRAS: PodcastExtras = { images: {}, episodes: {} };

export async function loadInitialDeck(
  supabase: ServerClient,
  userId: string | null,
  extrasFor: typeof podcastExtras = podcastExtras,
): Promise<InitialDeck> {
  const anchor = new Date().toISOString();
  const anchorMs = Date.parse(anchor);

  const [favoriteSets, favoritePodcastRows] = await Promise.all([
    getFavorites(supabase, userId),
    userId ? fetchFavoritePodcasts(supabase, userId).catch(() => []) : [],
  ]);
  const favorites = toFavoriteLists(favoriteSets);
  const f = fromFavoriteLists(favorites);

  const newsP = guard("news", () => fetchNewsPage(supabase, anchor, null));

  const gamesP = guard("games", async () => {
    const [live, fav, recent] = await Promise.all([
      fetchLiveGames(supabase, anchor),
      fetchFavoriteGames(supabase, anchor, favorites),
      fetchRecentGames(supabase, anchor, null),
    ]);
    // The upcoming band follows the recent one, so its first page is read now only when the recent band already ended.
    const upcoming = recent.done ? await fetchUpcomingGames(supabase, anchor, null) : null;
    const dates = new Map([...live.dates, ...fav.dates, ...recent.dates, ...(upcoming?.dates ?? [])]);
    const shown = new Set<string>();
    const games = orderGames(
      { live: live.games, favorites: fav.games, recent: recent.games, upcoming: upcoming?.games ?? [] },
      f,
      anchorMs,
      shown,
    );
    const pager: Pagers["games"] = {
      recent: recent.cursor,
      recentDone: recent.done,
      upcoming: upcoming?.cursor ?? null,
      upcomingDone: upcoming?.done ?? false,
      shown: [...shown],
    };
    return { items: gameCards(games, dates, favorites), hasMore: !(pager.recentDone && pager.upcomingDone), pager };
  });

  const marketsP = guard("markets", async () => {
    const [quoteRows, favNewsRows] = await Promise.all([
      fetchQuotes(supabase, favorites.tickers),
      fetchFavoriteCompanyNews(supabase, anchor, favorites.tickers),
    ]);
    const allQuotes = orderQuotes(quoteRows.map((r) => quoteItem(r, f)).filter((q): q is QuoteItem => q !== null));
    // The Indices card leads Markets, and its four tickers are not repeated as quote cards (Iain, 2026-12-09).
    const { indices, quotes } = splitIndices(allQuotes);
    const coreAndFavTickers = allQuotes.filter((q) => q.assetType === "stock").map((q) => q.ticker);
    const favNews = favNewsRows.map((r) => marketStoryItem(r, "company", f));
    const ctx: PageContext = { anchor, favorites, coreAndFavTickers };
    const start: Pagers["markets"] = {
      sources: {
        market: { buffer: [], done: false, cursorTs: null },
        company: { buffer: [], done: false, cursorTs: null },
      },
      cursors: { market: null, company: null },
      shownUrls: favNews.map((n) => n.url),
    };
    const page = await fetchMarketNewsPage(supabase, ctx, start);
    return {
      items: [...(indices ? [indices] : []), ...quotes.filter((q) => q.favorite), ...favNews, ...quotes.filter((q) => !q.favorite), ...page.items],
      hasMore: page.hasMore,
      pager: page.pager,
      coreAndFavTickers,
    };
  });

  const mediaP = guard("media", async () => {
    const curatedList = buildPodcastList(favoritePodcastRows).filter((p) => !p.favorited);
    const [videos, extras] = await Promise.all([
      fetchVideosPage(supabase, anchor, null, new Set()),
      extrasFor(favoritePodcastRows),
    ]);
    const favs = favoritePodcastRows.map((r) => podcastItem({ showId: r.show_id, name: r.name, imageUrl: r.image_url }, true));
    const shownVideos = videos.items.map((v) => (v.kind === "video" ? v.videoId : ""));
    // Spotify before YouTube (Iain, 2026-12-09): every podcast (favorites, then the curated shows) leads, and the
    // videos page in after them.
    const pager: Pagers["media"] = { cursor: videos.cursor, done: videos.done, shownVideos };
    const items = withPodcastExtras(orderMedia(favs, curatedPodcasts(curatedList), videos.items), extras);
    return { items, hasMore: !videos.done, pager };
  });

  const almanacP = guard("almanac", async () => almanacItems(await getMiscContent(supabase), new Date(anchor)));

  const [news, games, markets, media, almanac] = await Promise.all([newsP, gamesP, marketsP, mediaP, almanacP]);

  const lists: Lists = {
    news: news ? ok(news.items, !news.done) : failed,
    games: games ? ok(games.items, games.hasMore) : failed,
    markets: markets ? ok(markets.items, markets.hasMore) : failed,
    media: media ? ok(media.items, media.hasMore) : failed,
    almanac: almanac ? ok(almanac, false) : failed,
  };
  const pagers: Pagers = {
    news: news ? { cursor: news.cursor, done: news.done } : { cursor: null, done: false },
    games: games?.pager ?? { recent: null, recentDone: false, upcoming: null, upcomingDone: false, shown: [] },
    markets: markets?.pager ?? {
      sources: { market: { buffer: [], done: false, cursorTs: null }, company: { buffer: [], done: false, cursorTs: null } },
      cursors: { market: null, company: null },
      shownUrls: [],
    },
    media: media?.pager ?? { cursor: null, done: false, shownVideos: [] },
    almanac: null,
  };
  return { anchor, lists, pagers, favorites, coreAndFavTickers: markets?.coreAndFavTickers ?? [] };
}

/** Thrown so the cache keeps nothing; carries the deck so the page still renders what did load. */
class PartialDeck extends Error {
  constructor(readonly deck: InitialDeck) {
    super("a category's first page failed");
  }
}

const cachedPublicDeck = windowedCache(
  async (): Promise<InitialDeck> => {
    const deck = await loadInitialDeck(createStaticClient() as unknown as ServerClient, null, async () => NO_EXTRAS);
    if (Object.values(deck.lists).some((l) => l.status === "error")) throw new PartialDeck(deck);
    return deck;
  },
  ["scroll-public-deck-v2"],
  { revalidate: 60, tags: ["etl-data"] },
);

/** The signed-out deck. */
export async function loadPublicDeck(): Promise<InitialDeck> {
  const [deck, extras] = await Promise.all([
    cachedPublicDeck().catch((e) => {
      if (e instanceof PartialDeck) return e.deck;
      throw e;
    }),
    podcastExtras([]),
  ]);
  const { media } = deck.lists;
  return { ...deck, lists: { ...deck.lists, media: { ...media, items: withPodcastExtras(media.items, extras) } } };
}
