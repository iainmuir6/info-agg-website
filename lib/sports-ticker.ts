// The sports ticker's row shape and normaliser. Pure and client-safe, and deliberately NOT in the "use client"
// ticker component: a Server Component that imports a function from a "use client" module gets a client reference,
// and calling it throws ("Attempted to call ... from the server"). The layout's footer snapshot and /scroll both call
// normalizeSportsRows on the server.
import type { SupabaseClient } from "@supabase/supabase-js";
import { leagueShort } from "@/lib/leagues";
import { calledOffLabel, compactStatus, formatGameTime, gameState, isGameToday, type GameState } from "@/lib/sports-status";
import { APP_TIME_ZONE } from "@/lib/format-date";

const SPORTS_TICKER_SELECT =
  "id, home_team, away_team, home_abbrev, away_abbrev, home_logo, away_logo, home_score, away_score, status, status_detail, game_date, leagues(league)";
/** Games from the last 36h to the next 24h. */
const BACK_MS = 36 * 3600_000;
const AHEAD_MS = 24 * 3600_000;
/** How long after its start a game can still be live. */
const LIVE_LOOKBACK_MS = 8 * 3600_000;
/** Results and fixtures shown; every live game is. */
const RESULTS = 15;
const FIXTURES = 15;

/** The ticker's games, for the server snapshot (app/(public)/layout.tsx) and the browser's poll alike. Live games,
 *  results and fixtures are separate reads: one capped read fills with fixtures on a busy day and drops the live games.
 *  Throws when a read fails. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function readSportsTicker(sb: SupabaseClient<any, any, any>, now = Date.now()): Promise<SportsTickerItem[]> {
  const at = (ms: number) => new Date(now + ms).toISOString();
  const games = () => sb.from("sports_scores").select(SPORTS_TICKER_SELECT);
  const [started, finished, upcoming] = await Promise.all([
    games()
      .gte("game_date", at(-LIVE_LOOKBACK_MS))
      .lte("game_date", at(0))
      .not("status", "ilike", "%final%")
      .order("game_date", { ascending: false })
      .limit(200),
    // Finals: ESPN's "Final" and soccer's "Full Time" (gameState).
    games()
      .gte("game_date", at(-BACK_MS))
      .lte("game_date", at(0))
      .or("status.ilike.%final%,status.ilike.%full%time%")
      .order("game_date", { ascending: false })
      .limit(RESULTS),
    games()
      .gt("game_date", at(0))
      .lte("game_date", at(AHEAD_MS))
      .order("game_date", { ascending: true })
      .limit(FIXTURES),
  ]);
  const failed = [started, finished, upcoming].find((r) => r.error);
  if (failed?.error) throw new Error(failed.error.message);
  const inPlay = (started.data ?? []).filter((r) => gameState(r.status) !== "final");
  const rows = new Map(
    [...inPlay, ...(finished.data ?? []), ...(upcoming.data ?? [])].map((r) => [r.id, r]),
  );
  return normalizeSportsRows([...rows.values()]);
}

export type SportsSide = { abbr: string; name: string; logo: string | null; score: number | null };

export type SportsTickerItem = {
  id: string;
  /** The league's short tag ("NBA", "NCAAB", "EPL"). */
  league: string;
  leagueSlug: string;
  away: SportsSide;
  home: SportsSide;
  state: GameState;
  /** One short status: "F", "4:45 Q3", "▲ 7th", "7:30PM", "Thu 7:30PM". */
  status: string;
  at: number;
  /** ESPN's event id, when the select carried `event_id` (/scroll's game detail); the ticker does not need it. */
  eventId?: string | null;
};

const STATE_ORDER = { live: 0, scheduled: 1, final: 2, postponed: 3, canceled: 3 } as const;

/* eslint-disable @typescript-eslint/no-explicit-any */
export function normalizeSportsRows(rows: any[]): SportsTickerItem[] {
  const items: SportsTickerItem[] = (rows ?? []).map((r: any) => {
    const state = gameState(r.status);
    const isFinal = state === "final";
    const isLive = state === "live";
    const slug = r.leagues?.league ?? "";
    const side = (abbr: string | null, name: string | null, logo: string | null, score: number | null): SportsSide => ({
      abbr: abbr ?? (name ?? "").slice(0, 3).toUpperCase(),
      name: name ?? abbr ?? "",
      logo: logo ?? null,
      score,
    });
    const calledOff = calledOffLabel(state);
    let text: string;
    if (calledOff) text = calledOff;
    else if (isFinal) text = "F";
    else if (isLive) {
      const c = compactStatus(r.status_detail ?? "LIVE");
      text = [c.top, c.bottom].filter(Boolean).join(" ");
    } else {
      const time = formatGameTime(r.game_date);
      text = isGameToday(r.game_date)
        ? time
        : `${new Date(r.game_date).toLocaleDateString("en-US", { weekday: "short", timeZone: APP_TIME_ZONE })} ${time}`;
    }
    return {
      id: r.id,
      league: leagueShort(slug),
      leagueSlug: slug,
      away: side(r.away_abbrev, r.away_team, r.away_logo, r.away_score),
      home: side(r.home_abbrev, r.home_team, r.home_logo, r.home_score),
      state,
      status: text,
      at: r.game_date ? new Date(r.game_date).getTime() : 0,
      eventId: r.event_id ?? null,
    };
  });
  // What matters now first: live games, then what's coming (soonest first), then results (latest first). Within each,
  // a league's games stay together so its tag shows once per run.
  const leagueFirst = new Map<string, number>();
  const sorted = items.sort(
    (a, b) =>
      STATE_ORDER[a.state] - STATE_ORDER[b.state] ||
      (a.state === "final" ? b.at - a.at : a.at - b.at),
  );
  sorted.forEach((g, i) => {
    const k = `${g.state}:${g.leagueSlug}`;
    if (!leagueFirst.has(k)) leagueFirst.set(k, i);
  });
  return sorted
    .map((g, i) => ({ g, i }))
    .sort(
      (x, y) =>
        STATE_ORDER[x.g.state] - STATE_ORDER[y.g.state] ||
        leagueFirst.get(`${x.g.state}:${x.g.leagueSlug}`)! - leagueFirst.get(`${y.g.state}:${y.g.leagueSlug}`)! ||
        x.i - y.i,
    )
    .map(({ g }) => g);
}
/* eslint-enable @typescript-eslint/no-explicit-any */
