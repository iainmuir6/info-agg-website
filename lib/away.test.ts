import assert from "node:assert/strict";
import { test } from "node:test";
import { AWAY_MS, cacheWindow } from "@/lib/away";

test("a return after AWAY_MS is always in a later cache window than anything read before leaving", () => {
  const start = Date.parse("2026-12-31T04:58:00Z");
  for (let s = 0; s < 2 * AWAY_MS; s += 7_000) {
    const left = start + s;
    assert.ok(cacheWindow(left + AWAY_MS) > cacheWindow(left));
  }
});

test("visits close together share a window, so the cache still serves them", () => {
  const opens = Math.ceil(Date.parse("2026-12-31T12:00:00Z") / AWAY_MS) * AWAY_MS;
  assert.equal(cacheWindow(opens), cacheWindow(opens + AWAY_MS - 1));
});
