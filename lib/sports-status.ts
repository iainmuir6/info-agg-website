import { APP_TIME_ZONE, easternDayKey, formatDate, isTodayEastern } from "@/lib/format-date";
import { leagueBySlug } from "@/lib/leagues";

export type GameState = "final" | "live" | "scheduled" | "postponed" | "canceled";

/** A game's state from ESPN's status description, as `sports_scores.status` stores it. Soccer ends as "Full Time" and
 *  never says "final"; a break in play ("Halftime", "End of Period") is still a live game. A postponed or canceled game
 *  is neither played nor coming up. Anything else, a delay included, is still to be played. The AI briefing mirrors these
 *  (`_is_final` and `_is_called_off` in src/api/summary/summary_db_helper.py). */
export function gameState(status: string | null | undefined): GameState {
  const s = (status ?? "").toLowerCase();
  if (/postpon/.test(s)) return "postponed";
  if (/cancel/.test(s)) return "canceled";
  if (/final|full[ -]?time/.test(s)) return "final";
  if (/progress|live|half|end of|overtime|extra time|shootout/.test(s)) return "live";
  return "scheduled";
}

/** No sync runs overnight, so after midnight a late game can stay stored as Scheduled until the morning one: the day
 *  turns over this much later. */
const DAY_GRACE_MS = 8 * 3600_000;

/** Whether a game is still to come: not played or called off, today (or last night) or later in Eastern time. One whose
 *  start has passed stays until a sync marks it live, so it is never on no list. Shared by the league and team pages. */
export function stillToPlay(g: { status: string | null; game_date: string | null }, now: string | Date): boolean {
  return gameState(g.status) === "scheduled" && easternDay(g.game_date) >= easternDayKey(new Date(new Date(now).getTime() - DAY_GRACE_MS));
}

/** What a postponed or canceled game shows where its start time would go; null for any other game. `short` is for the
 *  narrow score rows. */
export function calledOffLabel(state: GameState, short = false): string | null {
  if (state === "postponed") return short ? "PPD" : "Postponed";
  if (state === "canceled") return short ? "CANC" : "Canceled";
  return null;
}

/** Game start time in Eastern, tight-packed with no space before AM/PM
 *  ("7:30 PM" → "7:30PM") — saves width in narrow score-row cells. */
export function formatGameTime(dateStr: string | null | undefined): string {
  if (!dateStr) return "";
  return new Date(dateStr)
    .toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: APP_TIME_ZONE })
    .replace(" ", "");
}

/** A game link's spoken name: both teams, then the score and status, or when it starts. */
export function gameLinkLabel(g: {
  home_team: string;
  away_team: string;
  home_score: number | string | null;
  away_score: number | string | null;
  status: string | null;
  status_detail: string | null;
  game_date: string | null;
}): string {
  const state = gameState(g.status);
  const teams = `${g.away_team} at ${g.home_team}`;
  const calledOff = calledOffLabel(state);
  if (calledOff) return `${teams}, ${calledOff}`;
  if (state === "scheduled") return [teams, `${formatDate(g.game_date)} ${formatGameTime(g.game_date)}`.trim()].filter(Boolean).join(", ");
  const score = `${g.away_team} ${g.away_score ?? "–"}, ${g.home_team} ${g.home_score ?? "–"}`;
  return `${score}, ${state === "final" ? "Final" : g.status_detail ?? "Live"}`;
}

/** True when a game's Eastern calendar date matches today's — compares by
 *  the same locale/timezone rendering rather than raw Date subtraction, so
 *  a 11pm ET game and a same-day midnight UTC read don't drift a day apart. */
export function isGameToday(dateStr: string | null | undefined): boolean {
  if (!dateStr) return true;
  return isTodayEastern(dateStr);
}

/** Sortable Eastern calendar-day key ("2026-07-29") — en-CA gives ISO order,
 *  and Eastern matches the timezone every game date is rendered in. */
export function easternDay(dateStr: string | null | undefined): string {
  return easternDayKey(dateStr);
}

/** Whole-day gap between two Eastern calendar-day keys ("2026-09-11" vs.
 *  "2026-09-13" → 2). Parsed at local noon so no timezone/DST rounding can
 *  shift the count by a day. */
function dayGap(a: string, b: string): number {
  const noon = (key: string) => new Date(`${key}T12:00:00`).getTime();
  return Math.round(Math.abs(noon(a) - noon(b)) / 86_400_000);
}

/**
 * Every game on the *leading* calendar day of a list — the most recent day that
 * has results (`"desc"`), or the next day that has fixtures (`"asc"`).
 *
 * This replaces an arbitrary `slice(0, N)`. A fixed count silently hides part of
 * a slate: MLB routinely plays 16 games a day, so "the 6 most recent" showed
 * less than half of one day while also mixing in games from previous days. A
 * day is the unit a reader actually thinks in, and it self-sizes per league.
 *
 * Undated rows are ignored when picking the day, and excluded from the result
 * (they can't belong to a day). If nothing has a date, the input is returned
 * unchanged rather than emptied.
 *
 * `isFavorite`, when given, keeps a favorited team's game even when it falls
 * outside the leading day — college football in particular spreads one
 * "weekend" across Thu/Fri/Sat/Sun, so a favorite that played Friday was
 * silently dropped whenever Saturday had the larger slate. Two guards keep
 * this from over-including:
 *   - Only the SINGLE nearest outside day is added, never every day a
 *     favorite happens to appear on — otherwise a favorite with no bye
 *     showed its whole remaining schedule (`"asc"`) or every leftover row
 *     the fetch window still held (`"desc"`).
 *   - On the `"desc"` (results) side, that day must be within
 *     `maxFavoriteGapDays` of the leading day — otherwise, whenever a
 *     favorite's actual next game hadn't happened yet, the nearest thing in
 *     the fetch window could be a weeks-stale leftover (an NFL preseason
 *     finale from three weeks back), which reads as a current result.
 *     Unbounded on `"asc"` (upcoming): a team's real next fixture is
 *     legitimately a week-plus out for a weekly league like the NFL.
 * The caller's `byDayThenFavorites` pass already sorts multi-day input
 * correctly (day first, favorite as the tiebreak second), so the extra day's
 * games just need to survive this filter to land in the right place.
 */
export function leadingDaySlate<T>(
  items: T[],
  getDate: (item: T) => string | null | undefined,
  direction: "desc" | "asc",
  isFavorite?: (item: T) => boolean,
  maxFavoriteGapDays = 5,
): T[] {
  const days = items.map((i) => easternDay(getDate(i))).filter((d) => d !== "");
  if (days.length === 0) return items;
  const target = days.reduce((best, d) =>
    direction === "desc" ? (d > best ? d : best) : (d < best ? d : best),
  );
  const leading = items.filter((i) => easternDay(getDate(i)) === target);
  if (!isFavorite) return leading;

  let nearestDay: string | null = null;
  for (const item of items) {
    const day = easternDay(getDate(item));
    if (!day || day === target || !isFavorite(item)) continue;
    const inDirection = direction === "desc" ? day < target : day > target;
    if (!inDirection) continue;
    if (direction === "desc" && dayGap(day, target) > maxFavoriteGapDays) continue;
    const better =
      nearestDay === null || (direction === "desc" ? day > nearestDay : day < nearestDay);
    if (better) nearestDay = day;
  }
  if (nearestDay === null) return leading;
  return [...leading, ...items.filter((i) => easternDay(getDate(i)) === nearestDay && isFavorite(i))];
}

/** The results side of a league's card: the leading day of games actually played, plus any called off on the days it
 *  shows. A postponed game alone never becomes the leading day and hides the last real results. */
export function resultsSlate<T extends { status: string | null; game_date: string | null }>(
  items: T[],
  isFavorite?: (item: T) => boolean,
): T[] {
  const calledOff = (g: T) => calledOffLabel(gameState(g.status)) !== null;
  const slate = leadingDaySlate(items.filter((g) => !calledOff(g)), (g) => g.game_date, "desc", isFavorite);
  const days = new Set(slate.map((g) => easternDay(g.game_date)));
  return [...slate, ...items.filter((g) => calledOff(g) && days.has(easternDay(g.game_date)))];
}

/** The schedule side of a league's card: the coming day, and last night's games no sync has marked live or final yet,
 *  which stand beside it and never in place of it, each soonest first whatever order they were read in. Shared by Home's
 *  cards and /sports. */
export function scheduleSlate<T extends { status: string | null; game_date: string | null }>(
  items: T[],
  now: string | Date,
  isFavorite?: (item: T) => boolean,
): { lastNight: T[]; slate: T[] } {
  const today = easternDayKey(now);
  const start = (g: T) => Date.parse(g.game_date ?? "") || 0;
  const coming = items.filter((g) => stillToPlay(g, now)).sort((a, b) => start(a) - start(b));
  return {
    lastNight: coming.filter((g) => easternDay(g.game_date) < today),
    slate: leadingDaySlate(coming.filter((g) => easternDay(g.game_date) >= today), (g) => g.game_date, "asc", isFavorite),
  };
}

/** The first whole days of a date-ordered read, enough to hold `atLeast` games: a day is never cut partway. A read that
 *  filled its `limit` may have stopped inside its last day, so that day is dropped unless it is the only one. */
export function wholeDays<T extends { game_date: string | null }>(rows: T[], limit: number, atLeast: number): T[] {
  const day = (g: T) => easternDay(g.game_date);
  let full = rows;
  if (rows.length >= limit) {
    const earlier = rows.filter((g) => day(g) !== day(rows[rows.length - 1]));
    if (earlier.length > 0) full = earlier;
  }
  let end = atLeast;
  while (end < full.length && day(full[end]) === day(full[end - 1])) end++;
  return full.slice(0, end);
}

/** Human label for a day key from `easternDay` ("2026-07-29" → "Jul 29"). */
export function formatDayKey(dayKey: string): string {
  if (!dayKey) return "";
  // Parse as local noon so the key's own calendar date can't shift a day.
  const [y, m, d] = dayKey.split("-").map(Number);
  if (!y || !m || !d) return dayKey;
  return new Date(y, m - 1, d, 12).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Short Eastern calendar date for a game that isn't today ("8/7"). */
export function formatGameDateShort(dateStr: string | null | undefined): string {
  if (!dateStr) return "";
  return new Date(dateStr).toLocaleDateString("en-US", {
    month: "numeric",
    day: "numeric",
    timeZone: APP_TIME_ZONE,
  });
}

/** Compact a live game status so it fits a narrow status column.
 *
 *  ESPN's status_detail is verbose ("1:21 - 1st Quarter", "Top 1st"), and a
 *  single narrow line truncates it to noise like "1:21 -". Splitting it into
 *  two short lines uses the cell's height instead of its width.
 *
 *    "1:21 - 1st Quarter" → 1:21 / 1st
 *    "Top 1st"            → ▲    / 1st
 *    "Bot 4th"            → ▼    / 4th
 *    "End of 2nd"         → End  / 2nd
 */
export type CompactStatus = { top: string; bottom: string };

export function compactStatus(detail: string | null | undefined): CompactStatus {
  const s = (detail ?? "").trim();
  if (!s) return { top: "LIVE", bottom: "" };

  const half = s.match(/^(Top|Bot(?:tom)?|Mid(?:dle)?)\s+(.*)$/i);
  if (half) {
    const marker = /^top$/i.test(half[1]) ? "▲" : /^mid/i.test(half[1]) ? "•" : "▼";
    return { top: marker, bottom: shortPeriod(half[2]) };
  }

  // "1:21 - 1st Quarter" / "1:21 - 1st"
  const clocked = s.match(/^([\d:]+)\s*-\s*(.*)$/);
  if (clocked) return { top: clocked[1], bottom: shortPeriod(clocked[2]) };

  const endOf = s.match(/^End\s+of\s+(.*)$/i);
  if (endOf) return { top: "End", bottom: shortPeriod(endOf[1]) };

  if (/^half/i.test(s)) return { top: "Half", bottom: "" };

  const words = s.split(/\s+/);
  if (words.length === 1) return { top: shortPeriod(s), bottom: "" };
  return { top: words[0], bottom: shortPeriod(words.slice(1).join(" ")) };
}

function shortPeriod(p: string): string {
  return p
    .replace(/\bQuarter\b/i, "")
    .replace(/\bPeriod\b/i, "")
    .replace(/\bInning\b/i, "")
    .replace(/\bHalf\b/i, "H")
    .trim();
}


/** Multi-word nicknames that must not be reduced to their last word. */
const TWO_WORD_NICKNAMES = new Set([
  "red sox", "white sox", "blue jays", "maple leafs", "trail blazers",
  "golden knights", "red wings", "blue jackets", "buffalo bills",
  // College
  "big green", "big red", "black bears", "black knights", "blue demons", "blue devils", "blue hens", "blue hose",
  "blue raiders", "crimson tide", "delta devils", "demon deacons", "fighting camels", "fighting hawks",
  "fighting illini", "fighting irish", "golden bears", "golden eagles", "golden flashes", "golden gophers",
  "golden griffins", "golden grizzlies", "golden hurricane", "golden lions", "great danes", "green wave",
  "horned frogs", "mean green", "mountain hawks", "nittany lions", "purple aces", "purple eagles", "ragin' cajuns",
  "rainbow warriors", "red flash", "red foxes", "red raiders", "red storm", "red wolves", "river hawks", "runnin' bulldogs",
  "scarlet knights", "screaming eagles", "sun devils", "tar heels", "thundering herd", "wolf pack", "yellow jackets",
]);

/** "Dallas Wings" → "Wings", "Boston Red Sox" → "Red Sox". */
function teamNickname(name: string): string {
  const words = name.split(/\s+/);
  if (words.length <= 1) return name;

  const lastTwo = words.slice(-2).join(" ").toLowerCase();
  if (words.length > 2 && TWO_WORD_NICKNAMES.has(lastTwo)) {
    return words.slice(-2).join(" ");
  }
  return words[words.length - 1];
}

/**
 * The part of a team's full name that tells it apart where space is tight (phone score rows, the widget): the nickname
 * for a pro team ("Wings"), the school for a college one ("Duke": dozens share Tigers), and a soccer club's whole name,
 * since United and City are nobody's own. Manchester is cut to Man, or a narrow row would truncate both clubs to it.
 */
export function shortTeamName(fullName: string | null | undefined, leagueSlug: string): string {
  const name = (fullName ?? "").trim();
  if (leagueBySlug(leagueSlug)?.sport === "soccer") return name.replace(/^Manchester /, "Man ");
  const nickname = teamNickname(name);
  const school = leagueSlug.includes("college") ? name.slice(0, name.length - nickname.length).trim() : "";
  return school || nickname;
}
