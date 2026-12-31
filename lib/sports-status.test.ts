import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gameState } from "@/lib/sports-status";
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
  for (const s of ["Postponed", "Canceled", "Delayed", "", null, undefined]) assert.equal(gameState(s), "scheduled");
});

test("ticker: a finished soccer match reads as final", () => {
  const [g] = normalizeSportsRows([
    { id: "1", status: "Full Time", status_detail: "FT", home_team: "Everton", away_team: "Fulham", home_score: 2, away_score: 2, game_date: "2026-12-06T14:00Z", leagues: { league: "eng.1" } },
  ]);
  assert.equal(g.state, "final");
  assert.equal(g.status, "F");
});
