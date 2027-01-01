// ESPN's game summary (site.api.espn.com/apis/site/v2/sports/{sport}/{league}/summary?event=…), trimmed from ~1MB to
// the few things a /scroll game card shows: the linescore with clock and possession, the win-probability game flow,
// each team's leaders, and a handful of team stats per sport. Pure and client-safe: the API route
// (app/api/games/[league]/[event]) runs it on the server, and the card only reads the typed result.
//
// ESPN's API is free, keyless and unofficial, so every field is optional here: a missing piece leaves its section empty
// and the card hides it.

import { gameState } from "@/lib/sports-status";

export type GameDetailState = "pre" | "in" | "post";

const DETAIL_STAGE: Record<GameDetailState, number> = { pre: 0, in: 1, post: 2 };
const STORED_STAGE: Record<string, number> = { scheduled: 0, live: 1, final: 2 };

/** ESPN's detail is an old copy: it has not started, or not finished, a game the database already has further along.
 *  A postponed or canceled game has no stage, so detail is never behind it. */
export function detailBehind(detail: GameDetailState, stored: string): boolean {
  return DETAIL_STAGE[detail] < (STORED_STAGE[stored] ?? 0);
}

export type GameDetailTeam = {
  id: string;
  abbr: string;
  /** "Boston Celtics". */
  name: string;
  /** "Celtics": ESPN's shortDisplayName, else the nickname, else the abbreviation. For phones. */
  short: string;
  logo: string | null;
  /** "#008348", or null when ESPN gave none. Not contrast-checked: see chartColors. */
  color: string | null;
  altColor: string | null;
  score: number | null;
  winner: boolean;
  possession: boolean;
  /** Overall record, "16-8". */
  record: string | null;
  /** Score per period, as ESPN shows it. */
  linescores: string[];
  /** Baseball's H and E. */
  hits: number | null;
  errors: number | null;
};

export type WinPoint = {
  /** The home side's chance of winning, 0 to 1. */
  home: number;
  /** "Q3", "H2", "P1", "Top 7", "OT". */
  period: string | null;
  clock: string | null;
  awayScore: number | null;
  homeScore: number | null;
};

export type Leader = { category: string; athlete: string; value: string };
export type TeamStat = { label: string; away: string; home: string };

export type GameDetail = {
  eventId: string;
  sport: string;
  state: GameDetailState;
  /** ESPN files a postponed or canceled game under "post", which is not a result: this says which, null for any other. */
  calledOff: "postponed" | "canceled" | null;
  /** ESPN's short status: "Final", "4:45 - 3rd", "12/10 - 8:15 PM EST". */
  status: string;
  clock: string | null;
  period: number | null;
  /** The linescore's column heads, one per period ("1" … "4", "OT", "2OT"). */
  periodLabels: string[];
  away: GameDetailTeam;
  home: GameDetailTeam;
  /** Football down and distance, baseball count and outs. */
  situation: string | null;
  /** Empty when ESPN has none (upcoming games, hockey, soccer, college baseball): the card hides the chart. */
  winProbability: WinPoint[];
  leaders: { away: Leader[]; home: Leader[] };
  stats: TeamStat[];
};

/** The most game-flow points sent to a card: plenty for a chart a phone wide, and it keeps a poll small. */
export const MAX_WIN_POINTS = 240;
/** Leader categories per team. */
export const MAX_LEADERS = 3;

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : typeof v === "number" ? String(v) : null);
const int = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
const hex = (v: unknown): string | null => {
  const s = str(v)?.replace(/^#/, "");
  return s && /^[0-9a-f]{6}$/i.test(s) ? `#${s.toLowerCase()}` : null;
};

/** Ordinal-free period labels. Regulation periods are numbered; beyond them "OT", "2OT" (baseball keeps numbering). */
export function periodLabels(sport: string, count: number, regulation: number): string[] {
  const reg = regulation > 0 ? regulation : count;
  return Array.from({ length: count }, (_, i) => {
    if (i < reg || sport === "baseball") return String(i + 1);
    const ot = i - reg + 1;
    return ot === 1 ? "OT" : `${ot}OT`;
  });
}

/** A short period tag for the game-flow tooltip: "Q3", "H2", "P1", "Top 7", "OT", "2OT". */
export function periodShort(sport: string, number: number | null, regulation: number, half?: string | null): string | null {
  if (number == null || number < 1) return null;
  if (sport === "baseball") {
    const side = (half ?? "").toLowerCase();
    return `${side.startsWith("bot") ? "Bot" : side.startsWith("top") ? "Top" : "Inn"} ${number}`;
  }
  if (regulation > 0 && number > regulation) {
    const ot = number - regulation;
    return ot === 1 ? "OT" : `${ot}OT`;
  }
  const prefix = sport === "hockey" ? "P" : sport === "soccer" || regulation === 2 ? "H" : "Q";
  return `${prefix}${number}`;
}

function team(c: Json, box: Json | undefined): GameDetailTeam {
  const t = c?.team ?? {};
  const bt = box?.team ?? {};
  const abbr = str(t.abbreviation) ?? str(bt.abbreviation) ?? "";
  const name = str(t.displayName) ?? str(bt.displayName) ?? abbr;
  const record = Array.isArray(c?.record)
    ? str((c.record.find((r: Json) => r?.type === "total") ?? c.record[0])?.summary ?? c.record[0]?.displayValue)
    : null;
  return {
    id: str(t.id) ?? "",
    abbr,
    name,
    short: str(t.shortDisplayName) ?? str(bt.shortDisplayName) ?? str(t.name) ?? str(bt.name) ?? abbr,
    logo: str(t.logo) ?? str(t.logos?.[0]?.href) ?? str(bt.logo) ?? null,
    color: hex(t.color) ?? hex(bt.color),
    altColor: hex(t.alternateColor) ?? hex(bt.alternateColor),
    score: int(c?.score),
    winner: c?.winner === true,
    possession: c?.possession === true,
    record,
    linescores: Array.isArray(c?.linescores) ? c.linescores.map((l: Json) => str(l?.displayValue ?? l?.value) ?? "–") : [],
    hits: int(c?.hits),
    errors: int(c?.errors),
  };
}

function situationText(sport: string, s: Json): string | null {
  if (!s || typeof s !== "object") return null;
  if (sport === "football") return str(s.shortDownDistanceText) ?? str(s.downDistanceText);
  if (sport === "baseball") {
    const outs = int(s.outs);
    const balls = int(s.balls);
    const strikes = int(s.strikes);
    const parts: string[] = [];
    if (balls != null && strikes != null) parts.push(`${balls}-${strikes}`);
    if (outs != null) parts.push(`${outs} Out${outs === 1 ? "" : "s"}`);
    return parts.length ? parts.join(", ") : null;
  }
  return null;
}

/** Every play the win probability can point at: `plays` (basketball, hockey, baseball) or the drives (football). */
function playsById(d: Json): Map<string, Json> {
  const m = new Map<string, Json>();
  for (const p of Array.isArray(d?.plays) ? d.plays : []) if (p?.id != null) m.set(String(p.id), p);
  for (const drive of Array.isArray(d?.drives?.previous) ? d.drives.previous : []) {
    for (const p of Array.isArray(drive?.plays) ? drive.plays : []) if (p?.id != null) m.set(String(p.id), p);
  }
  for (const p of Array.isArray(d?.drives?.current?.plays) ? d.drives.current.plays : []) if (p?.id != null) m.set(String(p.id), p);
  return m;
}

/** Evenly thinned to at most `max`, always keeping the first and last point. */
export function thin<T>(points: T[], max: number): T[] {
  if (points.length <= max || max < 2) return points;
  const out: T[] = [];
  const step = (points.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(points[Math.round(i * step)]);
  return out;
}

function winProbability(d: Json, sport: string, regulation: number): WinPoint[] {
  const wp = Array.isArray(d?.winprobability) ? d.winprobability : [];
  if (wp.length < 2) return [];
  const plays = playsById(d);
  const points: WinPoint[] = [];
  for (const w of wp) {
    const home = typeof w?.homeWinPercentage === "number" ? w.homeWinPercentage : Number(w?.homeWinPercentage);
    if (!Number.isFinite(home)) continue;
    const p = plays.get(String(w?.playId));
    points.push({
      home: Math.min(1, Math.max(0, home)),
      period: p ? periodShort(sport, int(p.period?.number), regulation, str(p.period?.type)) : null,
      clock: p ? str(p.clock?.displayValue) : null,
      awayScore: p ? int(p.awayScore) : null,
      homeScore: p ? int(p.homeScore) : null,
    });
  }
  return points.length < 2 ? [] : thin(points, MAX_WIN_POINTS);
}

function leadersFor(d: Json, teamId: string, abbr: string): Leader[] {
  const entry = (Array.isArray(d?.leaders) ? d.leaders : []).find(
    (l: Json) => str(l?.team?.id) === teamId || (abbr && str(l?.team?.abbreviation) === abbr),
  );
  const out: Leader[] = [];
  for (const cat of Array.isArray(entry?.leaders) ? entry.leaders : []) {
    const top = cat?.leaders?.[0];
    const athlete = str(top?.athlete?.shortName) ?? str(top?.athlete?.displayName);
    const value = str(top?.mainStat?.value) ?? str(top?.displayValue);
    const category = str(cat?.displayName) ?? str(cat?.name);
    if (!athlete || !value || !category) continue;
    out.push({ category, athlete, value });
    if (out.length >= MAX_LEADERS) break;
  }
  return out;
}

/** The key team stats per sport: [ESPN stat name, label, optional group (baseball), optional suffix]. */
type StatSpec = { name: string; label: string; group?: string; suffix?: string; scale?: number };
export const KEY_STATS: Record<string, StatSpec[]> = {
  basketball: [
    { name: "fieldGoalPct", label: "FG%" },
    { name: "threePointFieldGoalPct", label: "3P%" },
    { name: "freeThrowPct", label: "FT%" },
    { name: "totalRebounds", label: "Rebounds" },
    { name: "assists", label: "Assists" },
    { name: "totalTurnovers", label: "Turnovers" },
  ],
  football: [
    { name: "totalYards", label: "Total Yards" },
    { name: "netPassingYards", label: "Passing" },
    { name: "rushingYards", label: "Rushing" },
    { name: "turnovers", label: "Turnovers" },
    { name: "thirdDownEff", label: "3rd Down" },
    { name: "possessionTime", label: "Possession" },
  ],
  hockey: [
    { name: "shotsTotal", label: "Shots" },
    { name: "powerPlayGoals", label: "PP Goals" },
    { name: "faceoffPercent", label: "Faceoff %" },
    { name: "hits", label: "Hits" },
    { name: "blockedShots", label: "Blocks" },
    { name: "penaltyMinutes", label: "PIM" },
  ],
  baseball: [
    { name: "hits", label: "Hits", group: "batting" },
    { name: "homeRuns", label: "Home Runs", group: "batting" },
    { name: "walks", label: "Walks", group: "batting" },
    { name: "strikeouts", label: "Strikeouts", group: "batting" },
    { name: "runnersLeftOnBase", label: "Left On Base", group: "batting" },
    { name: "errors", label: "Errors", group: "fielding" },
  ],
  soccer: [
    { name: "possessionPct", label: "Possession", suffix: "%" },
    { name: "totalShots", label: "Shots" },
    { name: "shotsOnTarget", label: "On Target" },
    { name: "wonCorners", label: "Corners" },
    { name: "foulsCommitted", label: "Fouls" },
    { name: "saves", label: "Saves" },
  ],
};

function statValue(box: Json | undefined, spec: StatSpec): string | null {
  const stats: Json[] = Array.isArray(box?.statistics) ? box.statistics : [];
  const list = spec.group ? (stats.find((g) => g?.name === spec.group)?.stats ?? []) : stats;
  const s = (Array.isArray(list) ? list : []).find((x: Json) => x?.name === spec.name);
  const v = str(s?.displayValue);
  return v == null ? null : `${v}${spec.suffix ?? ""}`;
}

function teamStats(sport: string, away: Json | undefined, home: Json | undefined): TeamStat[] {
  const out: TeamStat[] = [];
  for (const spec of KEY_STATS[sport] ?? []) {
    const a = statValue(away, spec);
    const h = statValue(home, spec);
    if (a == null && h == null) continue;
    out.push({ label: spec.label, away: a ?? "–", home: h ?? "–" });
  }
  return out;
}

/** The ESPN summary → the card's shape. Null when the payload has no game in it. */
export function parseGameSummary(d: Json, sport: string): GameDetail | null {
  const comp = d?.header?.competitions?.[0];
  const competitors: Json[] = Array.isArray(comp?.competitors) ? comp.competitors : [];
  const awayC = competitors.find((c) => c?.homeAway === "away");
  const homeC = competitors.find((c) => c?.homeAway === "home");
  if (!comp || !awayC || !homeC) return null;

  const boxTeams: Json[] = Array.isArray(d?.boxscore?.teams) ? d.boxscore.teams : [];
  const boxFor = (c: Json, side: "away" | "home") =>
    boxTeams.find((t) => str(t?.team?.id) === str(c?.team?.id)) ?? boxTeams.find((t) => t?.homeAway === side);
  const awayBox = boxFor(awayC, "away");
  const homeBox = boxFor(homeC, "home");

  const st = comp.status ?? {};
  const rawState = str(st.type?.state);
  const state: GameDetailState = rawState === "in" || rawState === "post" ? rawState : "pre";
  const named = gameState(`${str(st.type?.name) ?? ""} ${str(st.type?.description) ?? ""}`);
  const calledOff = named === "postponed" || named === "canceled" ? named : null;
  const regulation = int(d?.format?.regulation?.periods) ?? 0;

  const away = team(awayC, awayBox);
  const home = team(homeC, homeBox);
  const sit = d?.situation ?? comp.situation;
  if (state === "in" && sit && sport === "football") {
    const pos = str(sit.possession);
    if (pos) {
      away.possession = away.id === pos;
      home.possession = home.id === pos;
    }
  }
  if (state !== "in") away.possession = home.possession = false;

  const live = state !== "pre" && !calledOff;
  const columns = Math.max(away.linescores.length, home.linescores.length);
  return {
    eventId: str(d?.header?.id) ?? str(comp.id) ?? "",
    sport,
    state,
    calledOff,
    status: str(st.type?.shortDetail) ?? str(st.type?.detail) ?? str(st.type?.description) ?? "",
    clock: state === "in" ? str(st.displayClock) : null,
    period: int(st.period),
    periodLabels: live ? periodLabels(sport, columns, regulation) : [],
    away: live ? away : { ...away, linescores: [] },
    home: live ? home : { ...home, linescores: [] },
    situation: state === "in" ? situationText(sport, sit) : null,
    winProbability: live ? winProbability(d, sport, regulation) : [],
    // Before a game, or with none played, ESPN's leaders are season leaders, and its box score is empty: neither is this game's.
    leaders: live ? { away: leadersFor(d, away.id, away.abbr), home: leadersFor(d, home.id, home.abbr) } : { away: [], home: [] },
    stats: live ? teamStats(sport, awayBox, homeBox) : [],
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/* ── Colours ─────────────────────────────────────────────────────────────── */

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const luminance = (h: string) => {
  const [r, g, b] = rgb(h).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const distance = (a: string, b: string) => {
  const x = rgb(a);
  const y = rgb(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};
/** Near white or near black vanishes against one of the two themes. */
const usable = (h: string | null) => !!h && luminance(h) < 0.8 && luminance(h) > 0.015;

/** Each side's chart colour: the team's own, its alternate when the main one is near white or black or too close to
 *  the other side's, else null (the chart falls back to the site's tokens). */
export function chartColors(away: Pick<GameDetailTeam, "color" | "altColor">, home: Pick<GameDetailTeam, "color" | "altColor">) {
  const h = usable(home.color) ? home.color : usable(home.altColor) ? home.altColor : null;
  const candidates = [away.color, away.altColor].filter(usable) as string[];
  const a = candidates.find((c) => !h || distance(c, h) > 0.3) ?? null;
  return { away: a, home: h };
}
