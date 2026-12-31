import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { calledOffLabel, gameState, resultsSlate } from "@/lib/sports-status";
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
