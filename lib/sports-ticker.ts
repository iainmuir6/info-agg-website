// The sports ticker's row shape and normaliser. Pure and client-safe, and deliberately NOT in the "use client"
// ticker component: a Server Component that imports a function from a "use client" module gets a client reference,
// and calling it throws ("Attempted to call ... from the server"). The layout's footer snapshot and /scroll both call
// normalizeSportsRows on the server.
import { leagueShort } from "@/lib/leagues";
import { compactStatus, formatGameTime, isGameToday } from "@/lib/sports-status";
import { APP_TIME_ZONE } from "@/lib/format-date";

/** One select for the server snapshot (app/(public)/layout.tsx) and the poll, so the two can never disagree. */
export const SPORTS_TICKER_SELECT =
  "id, home_team, away_team, home_abbrev, away_abbrev, home_logo, away_logo, home_score, away_score, status, status_detail, game_date, leagues(league)";
/** Games from the last 36h to the next 24h. */
export const sportsTickerWindow = () => ({
  from: new Date(Date.now() - 36 * 3600 * 1000).toISOString(),
  to: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
});

export type SportsSide = { abbr: string; name: string; logo: string | null; score: number | null };

export type SportsTickerItem = {
  id: string;
  /** The league's short tag ("NBA", "NCAAB", "EPL"). */
  league: string;
  leagueSlug: string;
  away: SportsSide;
  home: SportsSide;
  state: "final" | "live" | "scheduled";
  /** One short status: "F", "4:45 Q3", "▲ 7th", "7:30PM", "Thu 7:30PM". */
  status: string;
  at: number;
  /** ESPN's event id, when the select carried `event_id` (/scroll's game detail); the ticker does not need it. */
  eventId?: string | null;
};

const STATE_ORDER = { live: 0, scheduled: 1, final: 2 } as const;

/* eslint-disable @typescript-eslint/no-explicit-any */
export function normalizeSportsRows(rows: any[]): SportsTickerItem[] {
  const items: SportsTickerItem[] = (rows ?? []).map((r: any) => {
    const status = (r.status ?? "").toLowerCase();
    const isFinal = status.includes("final");
    const isLive = !isFinal && (status.includes("progress") || status.includes("live") || status.includes("half"));
    const slug = r.leagues?.league ?? "";
    const side = (abbr: string | null, name: string | null, logo: string | null, score: number | null): SportsSide => ({
      abbr: abbr ?? (name ?? "").slice(0, 3).toUpperCase(),
      name: name ?? abbr ?? "",
      logo: logo ?? null,
      score,
    });
    let text: string;
    if (isFinal) text = "F";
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
      state: isFinal ? "final" : isLive ? "live" : "scheduled",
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
