import assert from "node:assert/strict";
import { test } from "node:test";
import { latestPerDay } from "@/lib/quotes";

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
