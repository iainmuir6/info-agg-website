import assert from "node:assert/strict";
import { test } from "node:test";
import { readSportsTicker } from "@/lib/sports-ticker";

const NOW = Date.parse("2026-11-14T20:00:00Z");
const hours = (h: number) => new Date(NOW + h * 3600_000).toISOString();
const row = (id: string, status: string, h: number) => ({
  id, status, status_detail: status, game_date: hours(h), home_team: `Home ${id}`, away_team: `Away ${id}`,
  home_score: 1, away_score: 0, leagues: { league: "college-football" },
});

/** Just enough of the query builder to run the reader's filters over rows in memory. */
function fakeClient(table: ReturnType<typeof row>[], error: { message: string } | null = null) {
  const like = (s: string, p: string) => new RegExp(`^${p.replace(/%/g, ".*")}$`, "i").test(s);
  const query = () => {
    let out = [...table];
    const q = {
      gte: (_: string, v: string) => ((out = out.filter((r) => r.game_date >= v)), q),
      gt: (_: string, v: string) => ((out = out.filter((r) => r.game_date > v)), q),
      lte: (_: string, v: string) => ((out = out.filter((r) => r.game_date <= v)), q),
      not: (_: string, _op: string, p: string) => ((out = out.filter((r) => !like(r.status, p))), q),
      or: (f: string) => ((out = out.filter((r) => f.split(",").some((c) => like(r.status, c.split(".ilike.")[1])))), q),
      order: (_: string, o: { ascending: boolean }) =>
        (out.sort((a, b) => (o.ascending ? 1 : -1) * a.game_date.localeCompare(b.game_date)), q),
      limit: async (n: number) => ({ data: error ? null : out.slice(0, n), error }),
    };
    return q;
  };
  return { from: () => ({ select: query }) } as unknown as Parameters<typeof readSportsTicker>[0];
}

test("ticker: a slate of fixtures never crowds out live games", async () => {
  const table = [
    ...Array.from({ length: 60 }, (_, i) => row(`up${i}`, "Scheduled", 1 + i / 10)),
    ...Array.from({ length: 40 }, (_, i) => row(`fin${i}`, i % 2 ? "Final" : "Full Time", -5 - i / 10)),
    row("live1", "In Progress", -1),
    row("live2", "Halftime", -2),
  ];
  const items = await readSportsTicker(fakeClient(table), NOW);
  assert.deepEqual(items.slice(0, 2).map((g) => g.state), ["live", "live"]);
  assert.equal(items.find((g) => g.state === "scheduled")?.id, "up0");
  assert.equal(items.find((g) => g.state === "final")?.id, "fin0");
  assert.equal(items.filter((g) => g.state === "scheduled").length, 15);
  assert.equal(items.filter((g) => g.state === "final").length, 15);
});

test("ticker: a failed read throws rather than reading as no games", async () => {
  await assert.rejects(readSportsTicker(fakeClient([], { message: "down" }), NOW), /down/);
});
