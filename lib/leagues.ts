// League slug registry — powers the top-level /nba, /wnba, /mlb … routes and
// keeps display metadata in one place. Slugs match info_agg.leagues.league.

export type LeagueMeta = {
  slug: string;      // URL + DB slug
  label: string;     // display label
  short?: string;    // a tag for tight spots (the footer ticker); falls back to label
  sport: string;     // DB sport
  espn: string;      // ESPN URL path segment
  accent: string;
};

export const LEAGUES: LeagueMeta[] = [
  { slug: "nfl", label: "NFL", sport: "football", espn: "nfl", accent: "hsl(25 95% 50%)" },
  { slug: "nba", label: "NBA", sport: "basketball", espn: "nba", accent: "hsl(25 80% 55%)" },
  { slug: "wnba", label: "WNBA", sport: "basketball", espn: "wnba", accent: "hsl(310 78% 50%)" },
  { slug: "mlb", label: "MLB", sport: "baseball", espn: "mlb", accent: "hsl(220 80% 55%)" },
  { slug: "nhl", label: "NHL", sport: "hockey", espn: "nhl", accent: "hsl(200 80% 50%)" },
  {
    slug: "college-football",
    label: "NCAAF",
    sport: "football",
    espn: "college-football",
    accent: "hsl(15 85% 50%)",
  },
  {
    slug: "mens-college-basketball",
    label: "NCAAB",
    sport: "basketball",
    espn: "mens-college-basketball",
    accent: "hsl(40 90% 50%)",
  },
  {
    slug: "college-baseball",
    label: "NCAA Baseball",
    short: "NCAABB",
    sport: "baseball",
    espn: "college-baseball",
    accent: "hsl(200 70% 45%)",
  },
  { slug: "eng.1", label: "Premier League", short: "EPL", sport: "soccer", espn: "eng.1", accent: "hsl(142 65% 42%)" },
];

export function leagueBySlug(slug: string): LeagueMeta | undefined {
  return LEAGUES.find((l) => l.slug === slug.toLowerCase());
}

/** Short display label for a league slug ("college-football" -> "NCAAF").
 *
 *  Callers used to uppercase the raw slug, which spilled "COLLEGE-FOOTBALL"
 *  across two lines in the fixed-width favorites gutter. Falls back to the
 *  uppercased slug for any league not in LEAGUES. */
export function leagueLabel(slug: string): string {
  return leagueBySlug(slug)?.label ?? slug.toUpperCase();
}

/** The shortest tag for a league ("eng.1" -> "EPL"), for the ticker. */
export function leagueShort(slug: string): string {
  const meta = leagueBySlug(slug);
  return meta?.short ?? meta?.label ?? slug.toUpperCase();
}

/** ESPN gamecast URL for a game in this league. */
export function espnGameUrl(leagueSlug: string, eventId: string): string {
  const meta = leagueBySlug(leagueSlug);
  const path = meta?.espn ?? leagueSlug;
  return path.includes(".")
    ? `https://www.espn.com/soccer/match/_/gameId/${eventId}`
    : `https://www.espn.com/${path}/game/_/gameId/${eventId}`;
}

/** ESPN team page URL (abbreviation-based). */
export function espnTeamUrl(leagueSlug: string, abbrev: string): string {
  const meta = leagueBySlug(leagueSlug);
  const path = meta?.espn ?? leagueSlug;
  return path.includes(".")
    ? `https://www.espn.com/soccer/team/_/name/${abbrev.toLowerCase()}`
    : `https://www.espn.com/${path}/team/_/name/${abbrev.toLowerCase()}`;
}
