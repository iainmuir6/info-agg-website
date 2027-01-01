import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient, createStaticClient } from "@/lib/supabase/server";
import { orValue, rowsOf } from "@/lib/supabase/read";
import { leagueBySlug, espnGameUrl, espnTeamUrl } from "@/lib/leagues";
import { calledOffLabel, compactStatus, easternDay, formatGameTime, gameLinkLabel, gameState, stillToPlay } from "@/lib/sports-status";
import { FavoriteTeamButton } from "@/components/favorite-team-button";
import { GameResultsChart, type GameResultBar } from "@/components/game-results-chart";
import { formatDate } from "@/lib/format-date";
import { accentText, UP_TEXT } from "@/lib/contrast";
import { counted } from "@/lib/count";

type Score = {
  id: string;
  event_id: string | null;
  home_team: string;
  away_team: string;
  home_abbrev: string | null;
  away_abbrev: string | null;
  home_logo: string | null;
  away_logo: string | null;
  home_score: number | null;
  away_score: number | null;
  status: string | null;
  status_detail: string | null;
  game_date: string | null;
  venue: string | null;
  broadcast: string | null;
  season: number | null;
  season_type: number | null;
};

/** The team's full name from any of its games; the slug itself when it is already a name (a legacy link). */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ league: string; team: string }>;
}): Promise<Metadata> {
  const { league, team } = await params;
  const meta = leagueBySlug(league);
  if (!meta) return {};
  const raw = decodeURIComponent(team);
  const slug = raw.toUpperCase();
  const { data } = await createStaticClient()
    .from("sports_scores")
    .select("home_team, away_team, home_abbrev, leagues!inner(league)")
    .eq("leagues.league", meta.slug)
    .or(`home_abbrev.eq.${orValue(slug)},away_abbrev.eq.${orValue(slug)}`)
    .order("game_date", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return { title: raw };
  return { title: data.home_abbrev?.toUpperCase() === slug ? data.home_team : data.away_team };
}

export default async function TeamPage({
  params,
}: {
  params: Promise<{ league: string; team: string }>;
}) {
  const { league: leagueParam, team: teamParam } = await params;
  const meta = leagueBySlug(leagueParam);
  if (!meta) notFound();

  const supabase = await createClient();

  const [leagueRes, { data: claimsData }] = await Promise.all([
    supabase
      .from("leagues")
      .select("id, sport, league, display_name")
      .eq("league", meta.slug)
      .maybeSingle(),
    supabase.auth.getClaims(),
  ]);
  const leagueRow = rowsOf("leagues", leagueRes);
  if (!leagueRow) notFound();

  // Slugs are team abbreviations (e.g. /wnba/DAL). Legacy full-name links
  // still resolve via the name fallback below.
  const raw = decodeURIComponent(teamParam);
  const slug = raw.toUpperCase();

  const COLUMNS =
    "id, event_id, home_team, away_team, home_abbrev, away_abbrev, home_logo, away_logo, home_score, away_score, status, status_detail, game_date, venue, broadcast, season, season_type";

  // Filter by team in the query rather than pulling the league's most recent
  // games and filtering here — a busy league (MLB) would otherwise fill the
  // row limit with ~2 weeks of games and the record would miss the season.
  //
  // The 400 cap is newest-first, so it always covers the current season and
  // trims the oldest. That is safe today, but sports_scores is now retained
  // forever: a long-lived MLB team accrues ~200 rows a season, so within a
  // couple of years the cap would start biting into the season the page is
  // actually about. Bounding the fetch by game_date keeps this correct
  // regardless of how much history accumulates behind it — 18 months covers
  // the longest split-year season plus next season's published fixtures.
  const HISTORY_WINDOW_DAYS = 550;
  // Server Component: renders once per request and must read the wall clock.
  // The purity rule targets client components the compiler may memoise;
  // there is no pure way to ask "what time is it now" on the server.
  // eslint-disable-next-line react-hooks/purity
  const since = new Date(Date.now() - HISTORY_WINDOW_DAYS * 24 * 3600 * 1000).toISOString();

  const byTeam = () =>
    supabase
      .from("sports_scores")
      .select(COLUMNS)
      .eq("league_id", leagueRow.id)
      .gte("game_date", since)
      .order("game_date", { ascending: false })
      .limit(400);

  const abbrevRows = rowsOf(
    "sports_scores",
    await byTeam().or(`home_abbrev.eq.${orValue(slug)},away_abbrev.eq.${orValue(slug)}`),
  );

  let all = (abbrevRows ?? []) as Score[];
  if (all.length === 0) {
    // Legacy full-name link: match on team name (two queries, one per side).
    const [homeRes, awayRes] = await Promise.all([
      byTeam().eq("home_team", raw),
      byTeam().eq("away_team", raw),
    ]);
    all = [...((rowsOf("sports_scores", homeRes) ?? []) as Score[]), ...((rowsOf("sports_scores", awayRes) ?? []) as Score[])].sort(
      (a, b) => new Date(b.game_date ?? 0).getTime() - new Date(a.game_date ?? 0).getTime(),
    );
  }

  const matches = (s: Score, side: "home" | "away") => {
    const abbrev = (side === "home" ? s.home_abbrev : s.away_abbrev)?.toUpperCase();
    const name = side === "home" ? s.home_team : s.away_team;
    return abbrev === slug || name === raw;
  };

  const games = all;
  if (games.length === 0) notFound();

  const sample = games[0];
  const isHomeSample = matches(sample, "home");
  const teamName = isHomeSample ? sample.home_team : sample.away_team;
  const teamAbbrev = (isHomeSample ? sample.home_abbrev : sample.away_abbrev)?.toUpperCase() ?? slug;

  // The current season is the season of the most recent completed game.
  // sports_scores retains every season, so the tally must be scoped or last
  // season's wins get added to this one's. Deriving it from the latest final
  // (rather than max(season)) matters because ESPN publishes next season's
  // fixtures months early — the highest season present is often one with no
  // games played, which would read 0–0. `games` is already sorted newest
  // first. Falls back to counting everything when season is null on legacy
  // rows, which is the pre-existing behaviour.
  const currentSeason =
    games.find((g) => gameState(g.status) === "final" && g.season_type !== 1)?.season ?? null;

  const inCurrentSeason = (g: Score) => currentSeason == null || g.season === currentSeason;

  // Record from completed games — preseason games (season_type === 1) are
  // excluded from the tally but still shown in Recent Results, flagged.
  let wins = 0;
  let losses = 0;
  let draws = 0;
  for (const g of games) {
    if (gameState(g.status) !== "final") continue;
    if (g.season_type === 1) continue;
    if (!inCurrentSeason(g)) continue;
    const home = matches(g, "home");
    const own = home ? g.home_score : g.away_score;
    const opp = home ? g.away_score : g.home_score;
    if (own == null || opp == null) continue;
    if (own > opp) wins++;
    else if (own < opp) losses++;
    else draws++;
  }

  // Server Component: renders once per request and must read the wall clock.
  // The purity rule targets client components the compiler may memoise;
  // there is no pure way to ask "what time is it now" on the server.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  // A postponed or canceled game sits with the results, up to today, and never under Upcoming.
  const today = easternDay(new Date(now).toISOString());
  const results = games
    .filter((g) => {
      const state = gameState(g.status);
      return state === "final" || (!!calledOffLabel(state) && easternDay(g.game_date) <= today);
    })
    .slice(0, 30);

  // Margin-of-victory strip: every completed game oldest-first, not just the 30
  // in Recent Results. Preseason and prior seasons are excluded to match the
  // W–L record above — this strip is the visual form of that record.
  const resultBars: GameResultBar[] = games
    .filter((g) => gameState(g.status) === "final" && g.season_type !== 1 && inCurrentSeason(g))
    .map((g) => {
      const home = matches(g, "home");
      const own = home ? g.home_score : g.away_score;
      const opp = home ? g.away_score : g.home_score;
      if (own == null || opp == null) return null;
      return {
        id: g.id,
        date: g.game_date,
        isHome: home,
        own: Number(own),
        opp: Number(opp),
        oppAbbrev: ((home ? g.away_abbrev : g.home_abbrev) ?? (home ? g.away_team : g.home_team).slice(0, 3)).toUpperCase(),
        url: g.event_id ? espnGameUrl(meta.slug, g.event_id) : null,
      };
    })
    .filter((b): b is GameResultBar => b !== null)
    .reverse();
  const live = games.filter((g) => gameState(g.status) === "live");
  const upcoming = games
    .filter((g) => stillToPlay(g, new Date(now)))
    .sort((a, b) => new Date(a.game_date ?? 0).getTime() - new Date(b.game_date ?? 0).getTime())
    .slice(0, 8);

  const signedIn = !!claimsData?.claims;
  let initialFavorited = false;
  if (signedIn) {
    const fav = rowsOf(
      "watchlist_teams",
      await supabase
        .from("watchlist_teams")
        .select("id")
        .eq("league_id", leagueRow.id)
        .eq("team_name", teamName)
        .maybeSingle(),
    );
    initialFavorited = !!fav;
  }

  const accent = meta.accent;

  function ResultCell({ g }: { g: Score }) {
    const home = matches(g, "home");
    const own = home ? g.home_score : g.away_score;
    const opp = home ? g.away_score : g.home_score;
    const oppAbbrev = ((home ? g.away_abbrev : g.home_abbrev) ?? (home ? g.away_team : g.home_team).slice(0, 3)).toUpperCase();
    const oppLogo = home ? g.away_logo : g.home_logo;
    const isPreseason = g.season_type === 1;
    const state = gameState(g.status);
    const won = state === "final" && own != null && opp != null && own > opp;
    const lost = state === "final" && own != null && opp != null && own < opp;
    const url = g.event_id ? espnGameUrl(meta!.slug, g.event_id) : null;
    const when = g.game_date
      ? formatDate(g.game_date)
      : "";
    const tip = formatGameTime(g.game_date);
    const liveStatus = compactStatus(g.status_detail);

    return (
      <div className="tap-row relative bg-background px-2 py-2 hover:bg-secondary/50 transition-colors">
        {url && (
          <a href={url} target="_blank" rel="noopener noreferrer"
            aria-label={gameLinkLabel(g)} className="absolute inset-0" />
        )}
        {/* Grid rather than flex: these cells sit 4-5 up on wide screens, so
            the opponent column has to be able to shrink instead of pushing
            the score out of the cell. */}
        <div className="grid items-center gap-x-1 text-[11px] font-mono overflow-hidden [grid-template-columns:2.6rem_0.8rem_1.3rem_minmax(3.5ch,1fr)_auto]">
          {state === "live" ? (
            <span className="flex flex-col leading-none text-[8px]"
              style={{ color: UP_TEXT }} title={g.status_detail ?? "Live"}>
              <span className="truncate max-w-full">{liveStatus.top}</span>
              {liveStatus.bottom && <span className="truncate max-w-full">{liveStatus.bottom}</span>}
            </span>
          ) : (
            <span className="text-[9px] leading-tight text-muted-foreground whitespace-nowrap flex flex-col items-start">
              {when}
              {isPreseason && (
                <span className="text-[7px] font-bold px-0.5 border border-muted-foreground/40 text-muted-foreground/70 leading-tight">
                  PRE
                </span>
              )}
            </span>
          )}
          {state === "final" ? (
            <span className="font-black"
              style={{ color: won ? UP_TEXT : lost ? "hsl(0 72% 50%)" : undefined }}>
              {won ? "W" : lost ? "L" : "–"}
            </span>
          ) : (
            <span className="text-muted-foreground">·</span>
          )}
          <span className="text-[9px] text-muted-foreground">{home ? "vs" : "@"}</span>
          <Link href={`/${meta!.slug}/${oppAbbrev}`}
            className="relative z-10 flex items-center gap-1 font-bold hover:underline truncate">
            {oppLogo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={oppLogo} alt="" className="w-3.5 h-3.5 shrink-0 object-contain" />
            )}
            <span className="truncate">{oppAbbrev}</span>
          </Link>
          <span className="tabular-nums font-bold text-right whitespace-nowrap">
            {state === "scheduled" ? tip : calledOffLabel(state) ?? `${own ?? "–"}–${opp ?? "–"}`}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="px-3 sm:px-6 py-4 sm:py-6 space-y-6">
      {/* Header */}
      <div>
        <div className="rule-double mb-3" />
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-3xl font-black tracking-tight leading-none"
              style={{ fontFamily: "Georgia, serif" }}>
              <span style={{ color: accent }}>◉</span> {teamName}
            </h1>
            <div className="flex items-center gap-3 mt-2 flex-wrap">
              <Link href={`/${meta.slug}`}
                className="text-xs font-mono font-bold tracking-widest uppercase hover:underline"
                style={{ color: accentText(accent) }}>
                {leagueRow.display_name}
              </Link>
              <span className="text-[10px] font-mono text-muted-foreground">{teamAbbrev}</span>
              <FavoriteTeamButton
                leagueId={leagueRow.id}
                teamName={teamName}
                initialFavorited={initialFavorited}
                signedIn={signedIn}
              />
            </div>
          </div>

          <div className="flex items-center gap-4">
            {(wins > 0 || losses > 0 || draws > 0) && (
              <div className="text-right">
                <p className="text-[9px] font-mono uppercase tracking-widest text-muted-foreground">
                  {currentSeason ? `${currentSeason} Record` : "Record"}
                </p>
                <p className="text-2xl font-black font-mono tabular-nums leading-none">
                  {wins}–{losses}{draws > 0 && `–${draws}`}
                </p>
              </div>
            )}
            <a
              href={espnTeamUrl(meta.slug, teamAbbrev)}
              target="_blank"
              rel="noopener noreferrer"
              title={`${teamName} on ESPN`}
              className="flex items-center gap-1.5 border border-border px-3 py-2 hover:border-foreground transition-colors"
            >
              <span className="text-[11px] font-black tracking-tight" style={{ color: "hsl(0 72% 50%)" }}>
                ESPN
              </span>
              <span className="text-xs">↗</span>
            </a>
          </div>
        </div>
      </div>

      {live.length > 0 && (
        <section>
          <p className="text-[10px] font-mono tracking-widest text-muted-foreground uppercase mb-2">
            Live
          </p>
          <div className="grid grid-cols-1 gap-px bg-border border border-border">
            {live.map((g) => <ResultCell key={g.id} g={g} />)}
          </div>
        </section>
      )}

      <GameResultsChart games={resultBars} />

      {(upcoming.length > 0 || results.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {results.length > 0 && (
            <section className="min-w-0">
              <p className="text-[10px] font-mono tracking-widest text-muted-foreground uppercase mb-2">
                Recent Results — {counted(results.length, "game")}
              </p>
              {/* Grid keeps a full schedule compact instead of one row per game */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-border border border-border">
                {results.map((g) => <ResultCell key={g.id} g={g} />)}
              </div>
            </section>
          )}

          {upcoming.length > 0 && (
            <section className="min-w-0">
              <p className="text-[10px] font-mono tracking-widest text-muted-foreground uppercase mb-2">
                Upcoming
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-border border border-border">
                {upcoming.map((g) => <ResultCell key={g.id} g={g} />)}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
