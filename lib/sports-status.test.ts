import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { calledOffLabel, gameLinkLabel, gameState, resultsSlate, scheduleSlate, shortTeamName, stillToPlay, wholeDays } from "@/lib/sports-status";
import { normalizeSportsRows } from "@/lib/sports-ticker";

// The description ESPN sends is what the ETL stores in sports_scores.status.
const savedStatus = (name: string): string =>
  JSON.parse(readFileSync(join(process.cwd(), "lib/__fixtures__/espn", `${name}.json`), "utf8")).header.competitions[0]
    .status.type.description;

test("game state: saved finals are final, soccer's Full Time included", () => {
  assert.equal(savedStatus("epl-final"), "Full Time");
  for (const f of ["epl-final", "mlb-final", "nba-final", "nfl-final", "nhl-final"]) {
    assert.equal(gameState(savedStatus(f)), "final", f);
  }
  assert.equal(gameState("Final/OT"), "final");
  assert.equal(gameState("Final Score - After Extra Time"), "final");
});

test("game state: a break in play is live", () => {
  for (const s of ["In Progress", "Halftime", "End of Period", "First Half", "Second Half", "Overtime", "Shootout"]) {
    assert.equal(gameState(s), "live", s);
  }
});

test("game state: no result yet is scheduled", () => {
  assert.equal(gameState(savedStatus("nfl-pre")), "scheduled");
  for (const s of ["Delayed", "Rain Delay", "", null, undefined]) assert.equal(gameState(s), "scheduled");
});

test("game state: called off is neither played nor coming up", () => {
  for (const s of ["Postponed", "STATUS_POSTPONED"]) assert.equal(gameState(s), "postponed");
  for (const s of ["Canceled", "Cancelled", "STATUS_CANCELED"]) assert.equal(gameState(s), "canceled");
  assert.equal(calledOffLabel("postponed"), "Postponed");
  assert.equal(calledOffLabel("final"), null);
});

test("results slate: a postponed game never hides the last real results", () => {
  const g = (id: string, status: string, day: string) => ({ id, status, game_date: `2026-12-${day}T20:00:00Z` });
  const ids = (gs: { id: string }[]) => gs.map((x) => x.id);
  assert.deepEqual(ids(resultsSlate([g("a", "Postponed", "10"), g("b", "Final", "09"), g("c", "Canceled", "09")])), ["b", "c"]);
});

test("ticker: a postponed game says so and shows no score", () => {
  const [g] = normalizeSportsRows([
    { id: "1", status: "Postponed", status_detail: "Postponed", home_team: "A", away_team: "B", home_score: 0, away_score: 0, game_date: "2026-12-06T14:00Z", leagues: { league: "mlb" } },
  ]);
  assert.equal(g.state, "postponed");
  assert.equal(g.status, "Postponed");
});

test("ticker: a finished soccer match reads as final", () => {
  const [g] = normalizeSportsRows([
    { id: "1", status: "Full Time", status_detail: "FT", home_team: "Everton", away_team: "Fulham", home_score: 2, away_score: 2, game_date: "2026-12-06T14:00Z", leagues: { league: "eng.1" } },
  ]);
  assert.equal(g.state, "final");
  assert.equal(g.status, "F");
});

test("a scheduled game stays to come all through its own Eastern day, started or not", () => {
  const now = "2026-12-31T03:30:00Z"; // 10:30pm on the 30th in New York
  const game = (status: string, game_date: string) => stillToPlay({ status, game_date }, now);
  assert.equal(game("Scheduled", "2026-12-31T00:00:00Z"), true); // 7pm tonight, not synced yet
  assert.equal(game("Scheduled", "2026-12-31T03:40:00Z"), true);
  assert.equal(game("Scheduled", "2026-12-30T01:00:00Z"), false); // last night
  assert.equal(game("Final", "2026-12-31T00:00:00Z"), false);
  // 2am on the 31st: a late game no sync has reached is still there. By 9am the morning sync has run.
  const late = { status: "Scheduled", game_date: "2026-12-31T03:30:00Z" };
  assert.equal(stillToPlay(late, "2026-12-31T07:00:00Z"), true);
  assert.equal(stillToPlay(late, "2026-12-31T14:00:00Z"), false);
  assert.equal(game("Postponed", "2027-01-02T00:00:00Z"), false);
});

test("whole days: the last day shown is filled out, and one a full read cut off is dropped", () => {
  const day = (d: number, n: number) => Array.from({ length: n }, () => ({ game_date: `2026-12-${d}T18:00:00Z` }));
  assert.equal(wholeDays([...day(20, 10), ...day(19, 30), ...day(18, 5)], 100, 24).length, 40);
  assert.equal(wholeDays(day(20, 10), 100, 24).length, 10);
  assert.equal(wholeDays([...day(20, 30), ...day(19, 20)], 50, 40).length, 30); // the 19th may be cut
  assert.equal(wholeDays(day(20, 50), 50, 24).length, 50); // one huge day
});

test("a game link names both teams with the score or the start", () => {
  const g = { home_team: "Lakers", away_team: "Celtics", home_score: 99, away_score: 101, status_detail: "Q4 1:21", game_date: "2026-12-31T00:30:00Z" };
  assert.equal(gameLinkLabel({ ...g, status: "Final" }), "Celtics 101, Lakers 99, Final");
  assert.equal(gameLinkLabel({ ...g, status: "In Progress" }), "Celtics 101, Lakers 99, Q4 1:21");
  assert.equal(gameLinkLabel({ ...g, status: "Scheduled" }), "Celtics at Lakers, Dec 30 7:30PM");
  assert.equal(gameLinkLabel({ ...g, status: "Postponed" }), "Celtics at Lakers, Postponed");
});

test("the schedule is the coming day, with last night's unmarked games beside it", () => {
  const g = (id: string, status: string, game_date: string) => ({ id, status, game_date });
  const games = [
    g("done", "Final", "2026-12-31T01:00:00Z"),
    g("late", "Scheduled", "2026-12-31T03:30:00Z"), // 10:30 PM on the 30th
    g("today", "Scheduled", "2027-01-01T00:00:00Z"), // 7 PM on the 31st
    g("off", "Postponed", "2027-01-01T00:00:00Z"),
    g("next", "Scheduled", "2027-01-02T00:00:00Z"),
  ];
  const ids = (now: string) => {
    const { lastNight, slate } = scheduleSlate(games, now);
    return [lastNight.map((x) => x.id), slate.map((x) => x.id)];
  };
  assert.deepEqual(ids("2026-12-31T06:00:00Z"), [["late"], ["today"]]); // 1 AM on the 31st
  assert.deepEqual(ids("2026-12-31T15:00:00Z"), [[], ["today"]]); // By mid-morning it is not coming any more.
  // Started but not marked yet: still on the schedule, not dropped.
  assert.deepEqual(ids("2027-01-01T00:10:00Z"), [[], ["today"]]);
});

test("games that started but are not marked yet keep the schedule in start order", () => {
  const g = (id: string, game_date: string) => ({ id, status: "Scheduled", game_date });
  // As the pages hand them over: started ones newest first, then the ones to come.
  const games = [
    g("7:30", "2027-01-01T00:30:00Z"),
    g("7:00", "2027-01-01T00:00:00Z"),
    g("1:00", "2026-12-31T18:00:00Z"),
    g("8:00", "2027-01-01T01:00:00Z"),
  ];
  assert.deepEqual(scheduleSlate(games, "2027-01-01T00:40:00Z").slate.map((x) => x.id), ["1:00", "7:00", "7:30", "8:00"]);
  const late = [g("10:30", "2026-12-31T03:30:00Z"), g("10:00", "2026-12-31T03:00:00Z")];
  assert.deepEqual(scheduleSlate(late, "2026-12-31T06:00:00Z").lastNight.map((x) => x.id), ["10:00", "10:30"]);
});

test("a team's short name tells it apart: nickname for a pro team, school for a college, the club's own name in soccer", () => {
  assert.equal(shortTeamName("Dallas Wings", "wnba"), "Wings");
  assert.equal(shortTeamName("Boston Red Sox", "mlb"), "Red Sox");
  assert.equal(shortTeamName("LSU Tigers", "college-football"), "LSU");
  assert.equal(shortTeamName("Duke Blue Devils", "mens-college-basketball"), "Duke");
  assert.equal(shortTeamName("Miami (OH) RedHawks", "college-football"), "Miami (OH)");
  const united = ["Manchester United", "Newcastle United", "West Ham United", "Leeds United", "Manchester City"];
  assert.deepEqual(united.map((t) => shortTeamName(t, "eng.1")), ["Man United", "Newcastle United", "West Ham United", "Leeds United", "Man City"]);
  assert.equal(shortTeamName("Arsenal", "eng.1"), "Arsenal");
  for (const empty of ["", null, undefined]) assert.equal(shortTeamName(empty, "nfl"), "");
  assert.equal(shortTeamName("Navy", "college-football"), "Navy");
});
