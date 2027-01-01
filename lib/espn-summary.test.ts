import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  chartColors,
  detailBehind,
  MAX_LEADERS,
  MAX_WIN_POINTS,
  parseGameSummary,
  periodLabels,
  periodShort,
  thin,
} from "@/lib/espn-summary";

// Real ESPN summaries, trimmed to the parts the parser reads (lib/__fixtures__/espn/).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const fixture = (name: string): any => JSON.parse(readFileSync(join(process.cwd(), "lib/__fixtures__/espn", `${name}.json`), "utf8"));

test("detail is behind only when the stored game is further along", () => {
  assert.equal(detailBehind("pre", "live"), true);
  assert.equal(detailBehind("pre", "final"), true);
  assert.equal(detailBehind("in", "final"), true);
  assert.equal(detailBehind("post", "final"), false);
  assert.equal(detailBehind("post", "scheduled"), false);
  assert.equal(detailBehind("in", "live"), false);
  assert.equal(detailBehind("pre", "postponed"), false);
});

test("a postponed or canceled game is called off, not a result, and shows none of the game's detail", () => {
  for (const [name, description, calledOff] of [
    ["STATUS_POSTPONED", "Postponed", "postponed"],
    ["STATUS_CANCELED", "Canceled", "canceled"],
  ]) {
    const d = fixture("nba-final");
    Object.assign(d.header.competitions[0].status.type, { name, description, state: "post" });
    const g = parseGameSummary(d, "basketball")!;
    assert.equal(g.calledOff, calledOff);
    assert.deepEqual([g.periodLabels, g.winProbability, g.stats, g.leaders.away], [[], [], [], []]);
  }
  assert.equal(parseGameSummary(fixture("nba-final"), "basketball")!.calledOff, null);
  assert.equal(parseGameSummary(fixture("nfl-pre"), "football")!.calledOff, null);
});

test("nba final: teams, linescore, win probability with play context, leaders, key stats", () => {
  const d = parseGameSummary(fixture("nba-final"), "basketball")!;
  assert.equal(d.state, "post");
  assert.equal(d.status, "Final");
  assert.equal(d.clock, null);
  assert.equal(d.away.abbr, "BOS");
  assert.equal(d.home.abbr, "ATL");
  assert.equal(d.away.score, 111);
  assert.equal(d.home.score, 97);
  assert.equal(d.away.winner, true);
  assert.equal(d.away.short, "Celtics");
  assert.equal(d.away.color, "#008348");
  assert.equal(d.away.record, "16-8");
  assert.deepEqual(d.periodLabels, ["1", "2", "3", "4"]);
  assert.deepEqual(d.away.linescores, ["32", "30", "27", "22"]);
  assert.ok(d.winProbability.length > 100 && d.winProbability.length <= MAX_WIN_POINTS);
  const first = d.winProbability[0];
  assert.equal(first.home, 0.428);
  assert.equal(first.period, "Q1");
  assert.equal(first.clock, "12:00");
  assert.equal(first.awayScore, 0);
  const last = d.winProbability[d.winProbability.length - 1];
  assert.equal(last.period, "Q4");
  // ESPN's last probability is the last play it rated, not the buzzer.
  assert.ok(last.awayScore! > 100 && last.awayScore! <= 111 && last.homeScore! <= 97);
  assert.ok(d.leaders.away.length > 0 && d.leaders.away.length <= MAX_LEADERS);
  assert.equal(d.leaders.home[0].category, "Points");
  assert.equal(d.leaders.home[0].athlete, "N. Alexander-Walker");
  assert.equal(d.leaders.home[0].value, "20");
  assert.deepEqual(
    d.stats.map((s) => s.label),
    ["FG%", "3P%", "FT%", "Rebounds", "Assists", "Turnovers"],
  );
  assert.equal(d.stats[0].away, "46");
});

test("nfl final: win probability finds its plays in the drives, leaders use the main stat", () => {
  const d = parseGameSummary(fixture("nfl-final"), "football")!;
  assert.equal(d.state, "post");
  assert.equal(d.away.abbr, "DET");
  assert.ok(d.winProbability.length > 100);
  assert.ok(d.winProbability.filter((p) => p.period).length > d.winProbability.length * 0.9);
  assert.equal(d.leaders.home[0].category, "Passing Yards");
  assert.equal(d.leaders.home[0].value, "253");
  assert.deepEqual(d.stats.map((s) => s.label), ["Total Yards", "Passing", "Rushing", "Turnovers", "3rd Down", "Possession"]);
  assert.equal(d.stats.find((s) => s.label === "Possession")!.away, "32:42");
});

test("nfl upcoming: compact, no season leaders or empty box score passed off as the game's", () => {
  const d = parseGameSummary(fixture("nfl-pre"), "football")!;
  assert.equal(d.state, "pre");
  assert.match(d.status, /PM/);
  assert.deepEqual(d.periodLabels, []);
  assert.deepEqual(d.winProbability, []);
  assert.deepEqual(d.leaders, { away: [], home: [] });
  assert.deepEqual(d.stats, []);
  assert.ok(d.home.record && /^\d+-\d+/.test(d.home.record));
});

test("nhl final: no win probability (the chart hides), hockey stats", () => {
  const d = parseGameSummary(fixture("nhl-final"), "hockey")!;
  assert.deepEqual(d.winProbability, []);
  assert.deepEqual(d.periodLabels, ["1", "2", "3"]);
  assert.equal(d.stats[0].label, "Shots");
  assert.equal(d.leaders.away[0].category, "Goals");
});

test("mlb final: R/H/E, half-inning periods, grouped batting stats, no leaders", () => {
  const d = parseGameSummary(fixture("mlb-final"), "baseball")!;
  assert.equal(d.periodLabels.length, 9);
  assert.equal(d.home.hits, 6);
  assert.equal(typeof d.away.errors, "number");
  assert.match(d.winProbability[0].period ?? "", /^(Top|Bot) \d$/);
  assert.equal(d.stats[0].label, "Hits");
  assert.equal(d.stats.at(-1)!.label, "Errors");
  assert.deepEqual(d.leaders, { away: [], home: [] });
});

test("epl final: halves, possession as a percentage, no win probability", () => {
  const d = parseGameSummary(fixture("epl-final"), "soccer")!;
  assert.equal(d.status, "FT");
  assert.deepEqual(d.periodLabels, ["1", "2"]);
  assert.deepEqual(d.winProbability, []);
  assert.equal(d.stats[0].label, "Possession");
  assert.match(d.stats[0].home, /%$/);
  assert.equal(d.home.short, "Everton");
});

test("live: clock, football possession and down and distance come through", () => {
  const raw = fixture("nfl-final");
  const comp = raw.header.competitions[0];
  comp.status = { displayClock: "4:12", period: 3, type: { state: "in", shortDetail: "4:12 - 3rd" } };
  raw.situation = { possession: comp.competitors.find((c: { homeAway: string }) => c.homeAway === "home").team.id, shortDownDistanceText: "3rd & 4" };
  const d = parseGameSummary(raw, "football")!;
  assert.equal(d.state, "in");
  assert.equal(d.status, "4:12 - 3rd");
  assert.equal(d.clock, "4:12");
  assert.equal(d.home.possession, true);
  assert.equal(d.away.possession, false);
  assert.equal(d.situation, "3rd & 4");
});

test("garbage in: null, never a throw", () => {
  assert.equal(parseGameSummary(null, "basketball"), null);
  assert.equal(parseGameSummary({ header: { competitions: [{}] } }, "basketball"), null);
  const d = parseGameSummary(
    { header: { competitions: [{ status: { type: { state: "in" } }, competitors: [{ homeAway: "home", team: { color: "zz" } }, { homeAway: "away" }] }] } },
    "hockey",
  )!;
  assert.equal(d.home.color, null);
  assert.deepEqual(d.winProbability, []);
});

test("period labels and short tags", () => {
  assert.deepEqual(periodLabels("basketball", 6, 4), ["1", "2", "3", "4", "OT", "2OT"]);
  assert.deepEqual(periodLabels("baseball", 10, 9).at(-1), "10");
  assert.equal(periodShort("basketball", 2, 2), "H2");
  assert.equal(periodShort("hockey", 4, 3), "OT");
  assert.equal(periodShort("baseball", 7, 9, "Bottom"), "Bot 7");
  assert.equal(periodShort("football", null, 4), null);
});

test("thin keeps the ends and the cap", () => {
  const xs = Array.from({ length: 1000 }, (_, i) => i);
  const t = thin(xs, 240);
  assert.equal(t.length, 240);
  assert.equal(t[0], 0);
  assert.equal(t.at(-1), 999);
  assert.deepEqual(thin([1, 2, 3], 240), [1, 2, 3]);
});

test("chart colours: own colour, alternate for white or a clash, else null for the tokens", () => {
  assert.deepEqual(chartColors({ color: "#008348", altColor: "#ffffff" }, { color: "#c8102e", altColor: "#fdb927" }), {
    away: "#008348",
    home: "#c8102e",
  });
  // Fulham's white falls to its red alternate.
  assert.equal(chartColors({ color: "#ffffff", altColor: "#cc0000" }, { color: "#0606fa", altColor: null }).away, "#cc0000");
  // Two near-identical reds: the away side takes its alternate.
  assert.equal(chartColors({ color: "#c8102e", altColor: "#fdb927" }, { color: "#c41230", altColor: null }).away, "#fdb927");
  assert.deepEqual(chartColors({ color: null, altColor: null }, { color: "#000000", altColor: null }), { away: null, home: null });
});
