// /scroll's shared types. Pure, client-safe: the misc payload types are type-only imports (lib/misc-content.ts is
// server-only, but `import type` is erased).
import type {
  CountryPayload,
  FactPayload,
  Holiday,
  OnThisDayEvent,
  WeatherPayload,
  WikipediaPayload,
  WordPayload,
} from "@/lib/misc-content";
import type { PodcastEpisode } from "@/lib/scroll/episodes";
import type { SportsTickerItem } from "@/lib/sports-ticker";

export type Category = "news" | "games" | "markets" | "media" | "almanac";
/** Media last (Iain, 2026-12-09). */
export const CATEGORY_ORDER: Category[] = ["news", "games", "markets", "almanac", "media"];
export const CATEGORY_LABEL: Record<Category, string> = {
  news: "News",
  games: "Games",
  markets: "Markets",
  media: "Media",
  almanac: "Almanac",
};
/** The category colours the site already uses (MISC_ACCENT in components/misc-cards.tsx for the Almanac). */
export const CATEGORY_ACCENT: Record<Category, string> = {
  news: "hsl(var(--news-accent))",
  games: "hsl(var(--sports-accent))",
  markets: "hsl(var(--markets-accent))",
  media: "hsl(var(--media-accent))",
  almanac: "hsl(265 70% 55%)",
};

export type AlmanacPayload =
  | { type: "weather"; city: string; data: WeatherPayload; fetchedAt: string; local?: boolean }
  | { type: "holidays"; holidays: Holiday[] }
  | { type: "country"; country: CountryPayload }
  | { type: "word"; word: WordPayload }
  | { type: "onthisday"; events: OnThisDayEvent[]; fetchedAt: string | null }
  | { type: "wikipedia"; page: WikipediaPayload }
  | { type: "fact"; fact: FactPayload };

type Base = {
  /** Unique across every category; also the seen-state key (lib/scroll/seen.ts). */
  key: string;
  category: Category;
  favorite: boolean;
  /** Where a tap or Enter goes. Null: the card is not a link. */
  href: string | null;
  external: boolean;
};

export type StoryItem = Base & {
  kind: "story";
  id: string;
  source: string;
  section: string | null;
  title: string;
  abstract: string | null;
  imageUrl: string | null;
  publishedAt: string;
  url: string;
};
export type GameItem = Base & {
  kind: "game";
  id: string;
  game: SportsTickerItem;
  gameDate: string;
  /** ESPN's event id: what the live detail (GET /api/games/[league]/[event]) is fetched by. Null: no detail. */
  eventId: string | null;
};
export type QuoteItem = Base & {
  kind: "quote";
  ticker: string;
  name: string | null;
  assetType: string;
  stockId: string;
  price: number | null;
  change: number | null;
  pct: number | null;
  quoteTimestamp: string;
};
/** One box of the Indices card: a core ETF's quote under the index it tracks ("S&P 500" for SPY). */
export type IndexBox = QuoteItem & { indexName: string };
/** Markets' first card (Iain, 2026-12-09): the four major indices in a 2x2 grid. Each box is its own link; `href` is the
 *  first box's, which Enter opens. */
export type IndicesItem = Base & { kind: "indices"; boxes: IndexBox[] };
export type MarketStoryItem = Base & {
  kind: "marketStory";
  id: string;
  source: "market" | "company";
  headline: string;
  summary: string | null;
  imageUrl: string | null;
  outlet: string | null;
  tickers: string[];
  publishedAt: string;
  url: string;
};
export type VideoItem = Base & {
  kind: "video";
  id: string;
  videoId: string;
  title: string;
  channel: string | null;
  thumbnailUrl: string | null;
  viewCount: number | null;
  duration: string | null;
  publishedAt: string | null;
};
export type PodcastItem = Base & {
  kind: "podcast";
  showId: string;
  name: string;
  imageUrl: string | null;
  /** The show's latest episode (Iain, 2026-12-09); null when Spotify had none or the call failed. */
  episode: PodcastEpisode | null;
};
export type AlmanacItem = Base & { kind: "almanac"; almanac: AlmanacPayload };

export type ScrollItem = StoryItem | GameItem | QuoteItem | IndicesItem | MarketStoryItem | VideoItem | PodcastItem | AlmanacItem;

/** A keyset position: the last row's raw DB timestamp string (never re-serialised: it carries microseconds) + its id. */
export type Cursor = { ts: string; id: string } | null;

/** What the deck navigates. Paging state lives beside it in `Pager` (lib/scroll/queries.ts), not in here. */
export type CategoryList = {
  items: ScrollItem[];
  hasMore: boolean;
  status: "idle" | "loading" | "error";
};

export type Lists = Record<Category, CategoryList>;
