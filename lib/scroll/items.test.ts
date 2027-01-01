import assert from "node:assert/strict";
import { test } from "node:test";
import type { Favorites } from "@/lib/favorites";
import type { MiscContent } from "@/lib/misc-content";
import {
  almanacAnchor,
  almanacItems,
  formatQuotePrice,
  gameHref,
  indicesItem,
  orderGames,
  orderMedia,
  podcastItem,
  videoItem,
  orderQuotes,
  quoteItem,
  splitIndices,
  withPodcastExtras,
} from "@/lib/scroll/items";
import type { SportsTickerItem } from "@/lib/sports-ticker";

const NOW = Date.parse("2026-12-09T18:00:00Z");
const H = 3600_000;

const game = (id: string, state: SportsTickerItem["state"], atMs: number, home = "Home FC", league = "nba"): SportsTickerItem => ({
  id,
  league: league.toUpperCase(),
  leagueSlug: league,
  away: { abbr: "AWY", name: "Away Club", logo: null, score: null },
  home: { abbr: "HOM", name: home, logo: null, score: null },
  state,
  status: "",
  at: atMs,
});

const favs = (teams: string[] = [], tickers: string[] = []): Favorites => ({ teams: new Set(teams), tickers: new Set(tickers) });

test("games: live first (favorites lead), favorite non-live next, then the recent and upcoming bands, each once", () => {
  const f = favs(["nba|boston celtics"]);
  const ids = orderGames(
    {
      live: [game("L1", "live", NOW - 2 * H), game("L2", "live", NOW - 1 * H), game("LF", "live", NOW - 3 * H, "Boston Celtics"), game("S", "scheduled", NOW - H)],
      favorites: [game("FU", "scheduled", NOW + 3 * H, "Boston Celtics"), game("FR", "final", NOW - 20 * H, "Boston Celtics"), game("LF", "live", NOW - 3 * H, "Boston Celtics")],
      recent: [game("R1", "final", NOW - 10 * H), game("FR", "final", NOW - 20 * H, "Boston Celtics"), game("R2", "final", NOW - 5 * H)],
      upcoming: [game("U2", "scheduled", NOW + 9 * H), game("U1", "scheduled", NOW + 2 * H)],
    },
    f,
    NOW,
  ).map((g) => g.id);
  assert.deepEqual(ids, ["LF", "L2", "L1", "FR", "FU", "R2", "R1", "U1", "U2"]);
});

test("games: a later page skips games already placed", () => {
  const shown = new Set(["R1"]);
  const ids = orderGames({ recent: [game("R1", "final", NOW - H), game("R3", "final", NOW - 30 * H)] }, favs(), NOW, shown);
  assert.deepEqual(ids.map((g) => g.id), ["R3"]);
  assert.ok(shown.has("R3"));
});

test("game href: favorite side's page, else the league page, else nothing", () => {
  assert.equal(gameHref(game("x", "final", NOW, "Boston Celtics"), favs(["nba|boston celtics"])), "/nba/HOM");
  assert.equal(gameHref(game("x", "final", NOW), favs()), "/nba");
  assert.equal(gameHref(game("x", "final", NOW, "X", "xfl"), favs()), null);
});

const qrow = (ticker: string, asset_type: string) => ({
  id: ticker,
  ticker,
  name: null,
  asset_type,
  stock_quotes: [{ current_price: 1, change_amount: 0, percent_change: 0, quote_timestamp: "2026-12-09T15:00:00Z" }],
});

test("quotes: favorites, then asset type, then ticker", () => {
  const f = favs([], ["SPY"]);
  const items = ["MSFT|stock", "AAPL|stock", "USDEUR|forex", "BTC-USD|crypto", "SPY|etf", "GC=F|commodity", "QQQ|etf"]
    .map((s) => quoteItem(qrow(s.split("|")[0], s.split("|")[1]), f)!)
    .filter(Boolean);
  assert.deepEqual(orderQuotes(items).map((q) => q.ticker), ["SPY", "AAPL", "MSFT", "QQQ", "USDEUR", "GC=F", "BTC-USD"]);
  assert.equal(items.find((q) => q.ticker === "SPY")!.href, "/markets/SPY");
  assert.equal(items.find((q) => q.ticker === "GC=F")!.href, "/markets/GC%3DF");
});

test("quote prices: FX has no dollar sign and four places", () => {
  assert.equal(formatQuotePrice(0.92314, "forex"), "0.9231");
  assert.equal(formatQuotePrice(1234.5, "stock"), "$1,234.50");
  assert.equal(formatQuotePrice(null, "stock"), "—");
});

test("almanac anchors", () => {
  assert.equal(almanacAnchor("weather", "New York,NY"), "weather-new-york-ny");
  assert.equal(almanacAnchor("weather", "Brora,Scotland"), "weather-brora-scotland");
  assert.equal(almanacAnchor("fact"), "facts");
  assert.equal(almanacAnchor("onthisday"), "onthisday");
});

test("almanac items follow /misc's order, one per city, page and fact", () => {
  const weather = { resolved_address: null, timezone: null, current: { temp: 1, feelslike: 1, humidity: 1, windspeed: 1, conditions: null, icon: null, sunrise: null, sunset: null }, forecast: [] };
  const misc: MiscContent = {
    weather: [
      { key: "New York,NY", payload: weather, fetched_at: "2026-12-09T12:00:00Z" },
      { key: "Chicago,IL", payload: weather, fetched_at: "2026-12-09T12:00:00Z" },
    ],
    holidays: [{ name: "Christmas", date: "2026-12-25" }],
    wikipedia: [{ title: "A" }, { title: "B" }],
    onThisDay: [{ year: 1900, text: "x" }],
    onThisDayAt: null,
    country: null,
    countryAt: null,
    word: { title: "quixotic" },
    facts: [{ text: "f1" }, { text: "f2" }],
    fetchedAt: null,
  };
  const items = almanacItems(misc, new Date(NOW));
  assert.deepEqual(
    items.map((i) => i.almanac.type),
    ["weather", "weather", "holidays", "word", "onthisday", "wikipedia", "wikipedia", "fact", "fact"],
  );
  assert.equal(items[0].href, "/misc#weather-new-york-ny");
  assert.equal(items[0].key, "weather:New York,NY:2026-12-09");
  assert.equal(items.at(-1)!.href, "/misc#facts");
  assert.ok(items.every((i) => !i.key.startsWith("summary")));
  // After midnight and before the next sync, yesterday's cards keep yesterday's keys, so today's still show.
  const overnight = almanacItems(
    { ...misc, onThisDayAt: "2026-12-09T12:00:00Z", country: { cca2: "IS" } as MiscContent["country"], countryAt: "2026-12-09T12:00:00Z" },
    new Date("2026-12-10T06:00:00Z"),
  ).map((i) => i.key);
  assert.ok(overnight.includes("onthisday:2026-12-09"));
  assert.ok(overnight.includes("country:IS:2026-12-09"));
});

const qrowAt = (ticker: string, asset_type: string, ts: string) => ({ ...qrow(ticker, asset_type), stock_quotes: [{ ...qrow(ticker, asset_type).stock_quotes[0], quote_timestamp: ts }] });

test("indices: SPY, QQQ, IWM, VXUS in that order, named, keyed by the newest quote's Eastern day", () => {
  const quotes = orderQuotes(
    [
      qrowAt("VXUS", "etf", "2026-12-09T20:00:00Z"),
      qrowAt("AAPL", "stock", "2026-12-09T20:00:00Z"),
      qrowAt("IWM", "etf", "2026-12-09T20:00:00Z"),
      qrowAt("SPY", "etf", "2026-12-10T02:30:00Z"), // still Dec 9 in New York
      qrowAt("QQQ", "etf", "2026-12-09T20:00:00Z"),
    ].map((r) => quoteItem(r, favs())!),
  );
  const ix = indicesItem(quotes)!;
  assert.deepEqual(ix.boxes.map((b) => b.ticker), ["SPY", "QQQ", "IWM", "VXUS"]);
  assert.deepEqual(ix.boxes.map((b) => b.indexName), ["S&P 500", "Nasdaq 100", "Russell 2000", "International"]);
  assert.equal(ix.key, "indices:2026-12-09");
  assert.equal(ix.href, "/markets/SPY");
  assert.equal(ix.category, "markets");
});

test("indices: the four tickers leave the quote list (favorite or not); none present means no card", () => {
  const f = favs([], ["SPY"]);
  const quotes = orderQuotes(["SPY|etf", "MSFT|stock", "QQQ|etf", "DIA|etf"].map((s) => quoteItem(qrow(s.split("|")[0], s.split("|")[1]), f)!));
  const { indices, quotes: rest } = splitIndices(quotes);
  assert.deepEqual(indices!.boxes.map((b) => b.ticker), ["SPY", "QQQ"]);
  assert.deepEqual(rest.map((q) => q.ticker), ["MSFT", "DIA"]);
  const none = splitIndices(quotes.filter((q) => q.ticker === "MSFT"));
  assert.equal(none.indices, null);
  assert.deepEqual(none.quotes.map((q) => q.ticker), ["MSFT"]);
});

test("podcasts take their covers and episodes, a favorite keeps its own cover, and other cards pass through", () => {
  const video = videoItem({ id: "1", video_id: "yt1", title: "V", channel_title: "C", thumbnail_url: null, published_at: "2026-12-09T00:00:00Z", view_count: 1, duration: null });
  const fav = podcastItem({ showId: "fav", name: "Fav", imageUrl: "own.jpg" }, true);
  const cur = podcastItem({ showId: "cur", name: "Cur", imageUrl: null }, false);
  const ep = { id: "e1", title: "E", url: "https://open.spotify.com/episode/e1", releaseDate: null, durationMs: null, description: null };
  const out = withPodcastExtras([fav, cur, video], { images: { fav: "other.jpg", cur: "cur.jpg" }, episodes: { cur: ep } });
  assert.deepEqual(out[0], fav);
  assert.deepEqual(out[1], podcastItem({ showId: "cur", name: "Cur", imageUrl: "cur.jpg" }, false, ep));
  assert.equal(out[2], video);
});

test("media: every podcast (favorites first) comes before the videos", () => {
  const v = videoItem({ id: "1", video_id: "yt1", title: "T", channel_title: null, thumbnail_url: null, published_at: "2026-12-09T10:00:00Z", view_count: null, duration: null });
  const fav = podcastItem({ showId: "fav", name: "Fav", imageUrl: null }, true);
  const cur = podcastItem({ showId: "cur", name: "Cur", imageUrl: null }, false);
  assert.deepEqual(orderMedia([fav], [cur], [v]).map((i) => i.key), ["podcast:fav", "podcast:cur", "video:yt1"]);
});
