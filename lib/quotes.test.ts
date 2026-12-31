import assert from "node:assert/strict";
import { test } from "node:test";
import { dropStaleQuotes, latestPerDay } from "@/lib/quotes";

test("latestPerDay keeps the latest quote per Eastern day, oldest day first", () => {
  const rows = [
    { quote_timestamp: "2026-12-08T20:00:00Z", p: 3 }, // Dec 8 3pm ET
    { quote_timestamp: "2026-12-08T15:00:00Z", p: 2 }, // Dec 8 10am ET
    { quote_timestamp: "2026-12-07T21:00:00Z", p: 1 }, // Dec 7 4pm ET
    // 03:00 UTC on Dec 9 is still Dec 8 in New York, and later than 3pm.
    { quote_timestamp: "2026-12-09T03:00:00Z", p: 4 },
  ];
  assert.deepEqual(
    latestPerDay(rows).map((r) => r.p),
    [1, 4],
  );
});

test("latestPerDay on nothing is nothing", () => {
  assert.deepEqual(latestPerDay([]), []);
});

test("a stock whose last quote is over a week behind the rest is dropped; a long weekend and no quote are not", () => {
  const row = (id: string, ts: string | null) => ({ id, quote: ts ? { quote_timestamp: ts } : null });
  const rows = [
    row("BTC", "2026-12-28T15:00:00Z"),
    row("AAPL", "2026-12-24T18:00:00Z"),
    row("GONE", "2026-12-20T21:00:00Z"),
    row("NEW", null),
  ];
  assert.deepEqual(dropStaleQuotes(rows).map((r) => r.id), ["BTC", "AAPL", "NEW"]);
  assert.deepEqual(dropStaleQuotes([]), []);
});
