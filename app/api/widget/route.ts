import { NextResponse } from "next/server";
import { espnGameUrl, leagueShort } from "@/lib/leagues";
import { isStockOrFund } from "@/lib/price";
import { getSiteUrl } from "@/lib/site-url";
import { compactStatus, gameState, teamNickname } from "@/lib/sports-status";
import { createStaticClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";
import { windowedCache } from "@/lib/windowed-cache";

// GET /api/widget feeds the "Info Agg Scores" Home Screen widget (a Claude widget on iOS). A widget cannot sign in or
// send a key, so this route is public and read-only by design: it answers with one fixed account's favorite teams'
// games and watchlist quotes (WIDGET_USER_ID) and the latest headlines, and nothing else. The widget shuffles between
// those three sections. Scores and news are anon-readable already; the
// only thing this reveals beyond the public site is which teams and tickers that account follows.
//
// Contract (the widget rejects any other shape):
//   { at, games: [{ id, league, away, home, awayCode, homeCode, awayLogo, homeLogo, awayScore, homeScore,
//     state: "live"|"pre"|"final", detail, start, url }], stocks: [{ ticker, name, price, pct, spark, url }],
//     headlines: [{ title, source, url, image }] }
// Logos and the headline photo are sent only from the hosts the widget is allowed to load (IMAGE_HOSTS), else null.
// Names are 14 characters at most and codes 4, because that is what the widget's columns hold.

const MAX_GAMES = 12;
const MAX_STOCKS = 8;
const MAX_HEADLINES = 6;
// Points in a ticker's sparkline: its most recent stored quotes, oldest first (a few trading days at the ETL's cadence).
const SPARK_POINTS = 24;
const NAME_MAX = 14;
const BACK_MS = 4 * 24 * 3600 * 1000;
const AHEAD_MS = 8 * 24 * 3600 * 1000;
const GAME_COLUMNS =
  "event_id, home_team, away_team, home_abbrev, away_abbrev, home_logo, away_logo, home_score, away_score, status, status_detail, game_date, leagues!inner(league)";
const IMAGE_HOSTS = ["https://a.espncdn.com/", "https://static01.nyt.com/"];
const SOURCE_LABELS: Record<string, string> = { nyt: "The New York Times" };

type GameRow = {
  event_id: string;
  home_team: string | null;
  away_team: string | null;
  home_abbrev: string | null;
  away_abbrev: string | null;
  home_logo: string | null;
  away_logo: string | null;
  home_score: number | null;
  away_score: number | null;
  status: string | null;
  status_detail: string | null;
  game_date: string | null;
  leagues: { league: string } | { league: string }[] | null;
};

type WidgetGame = {
  id: string;
  league: string;
  away: string;
  home: string;
  awayCode: string;
  homeCode: string;
  awayLogo: string | null;
  homeLogo: string | null;
  awayScore: number | null;
  homeScore: number | null;
  state: "live" | "pre" | "final";
  detail: string;
  start: string | null;
  url: string;
};

/** An image URL the widget may load, or null: it refuses a picture from any host it was not built for. */
const allowedImage = (url: string | null | undefined) =>
  url && IMAGE_HOSTS.some((host) => url.startsWith(host)) ? url : null;

/** The shared state, except that a game with no time to show (postponed, canceled, delayed) is left out. */
function widgetState(status: string | null): WidgetGame["state"] | null {
  const state = gameState(status);
  if (state === "live" || state === "final") return state;
  return status?.toLowerCase() === "scheduled" ? "pre" : null;
}

/** A name the widget's column holds: the nickname for pro teams, the school for college ones, else the code. */
function shortName(full: string | null, abbrev: string | null, college: boolean): string {
  const name = (full ?? "").trim();
  const nickname = teamNickname(name);
  const school = name.slice(0, name.length - nickname.length).trim();
  const pick = college && school ? school : nickname;
  return pick && pick.length <= NAME_MAX ? pick : (abbrev ?? pick).slice(0, NAME_MAX);
}

function toWidgetGame(row: GameRow, site: string): WidgetGame | null {
  const state = widgetState(row.status);
  const league = (Array.isArray(row.leagues) ? row.leagues[0] : row.leagues)?.league;
  if (!state || !league) return null;
  const college = league.includes("college");
  const live = compactStatus(row.status_detail);
  return {
    id: `${league}-${row.event_id}`,
    league: leagueShort(league),
    away: shortName(row.away_team, row.away_abbrev, college),
    home: shortName(row.home_team, row.home_abbrev, college),
    awayCode: (row.away_abbrev ?? "").slice(0, 4),
    homeCode: (row.home_abbrev ?? "").slice(0, 4),
    awayLogo: allowedImage(row.away_logo),
    homeLogo: allowedImage(row.home_logo),
    awayScore: state === "pre" ? null : row.away_score,
    homeScore: state === "pre" ? null : row.home_score,
    state,
    detail: state === "live" ? `${live.top} ${live.bottom}`.trim().slice(0, 10) : state === "final" ? "Final" : "",
    start: row.game_date,
    // The game on ESPN, which opens the ESPN app where it is installed (Iain, 2026-12-30); the league page here otherwise.
    url: /^\d{6,12}$/.test(row.event_id ?? "") ? espnGameUrl(league, row.event_id) : `${site}/${league}`,
  };
}

/** PostgREST `or()` value: double-quoted so a name with a comma, dot or parenthesis stays one value. */
const quoted = (value: string) => `"${value.replace(/[\\"]/g, "\\$&")}"`;

const STATE_ORDER: Record<WidgetGame["state"], number> = { live: 0, pre: 1, final: 2 };

/** Live first, then upcoming soonest first, then results newest first, so the cut to MAX_GAMES drops the oldest. */
function byUrgency(a: WidgetGame, b: WidgetGame): number {
  if (a.state !== b.state) return STATE_ORDER[a.state] - STATE_ORDER[b.state];
  const gap = Date.parse(a.start ?? "") - Date.parse(b.start ?? "");
  return (a.state === "final" ? -gap : gap) || 0;
}

async function loadWidgetData(userId: string) {
  const site = getSiteUrl();
  const anon = createStaticClient();
  const now = Date.now();
  const from = new Date(now - BACK_MS).toISOString();
  const to = new Date(now + AHEAD_MS).toISOString();

  // watchlist_teams is owner-only under RLS and a widget has no session, hence the service role for this one read.
  const { data: teams, error: teamsError } = await createServiceRoleClient()
    .schema("info_agg")
    .from("watchlist_teams")
    .select("team_name, league_id")
    .eq("user_id", userId);
  if (teamsError) throw new Error(`watchlist_teams: ${teamsError.message}`);

  const service = createServiceRoleClient().schema("info_agg");
  const { data: watched, error: watchedError } = await service
    .from("watchlist_stocks")
    .select("stock_id, stocks(ticker, name, asset_type)")
    .eq("user_id", userId)
    .order("added_at", { ascending: true })
    .limit(MAX_STOCKS);
  if (watchedError) throw new Error(`watchlist_stocks: ${watchedError.message}`);

  const [perTeam, newsRes, quotes] = await Promise.all([
    Promise.all(
      (teams ?? []).map(async (team) => {
        const name = quoted(team.team_name);
        const { data, error } = await anon
          .from("sports_scores")
          .select(GAME_COLUMNS)
          .eq("league_id", team.league_id)
          .or(`home_team.eq.${name},away_team.eq.${name}`)
          .gte("game_date", from)
          .lte("game_date", to)
          .order("game_date", { ascending: true })
          .limit(40);
        if (error) throw new Error(`sports_scores: ${error.message}`);
        const games = ((data ?? []) as GameRow[])
          .map((row) => toWidgetGame(row, site))
          .filter((game): game is WidgetGame => game !== null);
        // Per team: anything live, the last result, and the next fixture. A whole week of one team would crowd out the rest.
        const finals = games.filter((g) => g.state === "final");
        return [
          ...games.filter((g) => g.state === "live"),
          ...finals.slice(-1),
          ...games.filter((g) => g.state === "pre").slice(0, 1),
        ];
      }),
    ),
    anon
      .from("news_articles")
      .select("title, source, url, image_url")
      .order("published_at", { ascending: false })
      .limit(MAX_HEADLINES),
    Promise.all(
      (watched ?? []).map(async (row) => {
        const stock = (Array.isArray(row.stocks) ? row.stocks[0] : row.stocks) as
          | { ticker: string; name: string | null; asset_type: string | null }
          | null;
        const { data, error } = await anon
          .from("stock_quotes")
          .select("current_price, percent_change")
          .eq("stock_id", row.stock_id)
          // What the quote is for, not when it was fetched: a backfill stamps old closes with a fresh fetched_at.
          .order("quote_timestamp", { ascending: false })
          .limit(SPARK_POINTS);
        if (error) throw new Error(`stock_quotes: ${error.message}`);
        const quote = data?.[0];
        const spark = (data ?? [])
          .map((q) => (q.current_price === null ? NaN : Number(q.current_price)))
          .filter((price) => Number.isFinite(price))
          .reverse();
        if (!stock?.ticker || !quote || quote.percent_change == null) return null;
        return {
          ticker: stock.ticker,
          name: (stock.name ?? "").slice(0, 48),
          price: quote.current_price === null ? null : Number(quote.current_price),
          pct: Number(quote.percent_change),
          spark,
          // The stock on Robinhood, which opens the Robinhood app where it is installed (Iain, 2026-12-30); anything that is
          // not a stock or fund (BTC, GCUSD) has no page there, so it opens its own page here.
          url:
            isStockOrFund(stock.asset_type) && /^[A-Z]{1,5}$/.test(stock.ticker)
              ? `https://robinhood.com/stocks/${stock.ticker}`
              : `${site}/markets/${encodeURIComponent(stock.ticker)}`,
        };
      }),
    ),
  ]);

  if (newsRes.error) throw new Error(`news_articles: ${newsRes.error.message}`);

  const seen = new Set<string>();
  const games = perTeam
    .flat()
    .filter((game) => !seen.has(game.id) && seen.add(game.id))
    .sort(byUrgency);
  const headlines = (newsRes.data ?? [])
    .filter((n) => n.title)
    .map((n) => ({ title: (n.title as string).slice(0, 160), source: SOURCE_LABELS[n.source ?? ""] ?? n.source ?? "", url: n.url ?? `${site}/news`, image: allowedImage(n.image_url) }));

  const stocks = quotes.filter((quote) => quote !== null);

  return { at: new Date(now).toISOString(), games: games.slice(0, MAX_GAMES), stocks, headlines };
}

// One minute, and refreshed with the rest of the site's data when an ETL run lands (tag: etl-data). Windowed, or the
// widget, which asks only now and then, would always be handed the scores of the time before.
const cachedWidgetData = windowedCache(loadWidgetData, ["widget-feed-v4"], { revalidate: 60, tags: ["etl-data"] });

export async function GET() {
  const userId = process.env.WIDGET_USER_ID;
  if (!userId) {
    return NextResponse.json({ error: "WIDGET_USER_ID is not set" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  try {
    return NextResponse.json(await cachedWidgetData(userId), {
      headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" },
    });
  } catch (e) {
    console.error("[widget] feed failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Feed unavailable" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
