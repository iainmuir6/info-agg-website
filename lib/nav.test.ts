import assert from "node:assert/strict";
import { test } from "node:test";
import { trailFor } from "@/lib/nav";

const hrefs = (p: string) => trailFor(p).map((c) => `${c.label} ${c.href}`);

test("section pages have no way back", () => {
  for (const p of ["/", "/news", "/sports", "/markets", "/media", "/economy", "/misc", "/nope"]) {
    assert.deepEqual(trailFor(p), [], p);
  }
});

test("detail pages list every page above, nearest first", () => {
  assert.deepEqual(hrefs("/markets/AAPL"), ["Markets /markets", "Home /"]);
  assert.deepEqual(hrefs("/summary"), ["Home /"]);
  assert.deepEqual(hrefs("/profile"), ["Home /"]);
  assert.deepEqual(hrefs("/scroll"), ["Home /"]);
  assert.deepEqual(trailFor("/scroll/x"), []);
  assert.deepEqual(hrefs("/dashboard"), ["Profile /profile", "Home /"]);
  assert.deepEqual(hrefs("/dashboard/activity"), ["Dashboard /dashboard", "Profile /profile", "Home /"]);
  assert.deepEqual(hrefs("/dashboard/activity/"), ["Dashboard /dashboard", "Profile /profile", "Home /"]);
});

test("league pages sit under Sports", () => {
  assert.deepEqual(hrefs("/nba"), ["Sports /sports", "Home /"]);
  assert.deepEqual(hrefs("/eng.1/ARS"), ["Premier League /eng.1", "Sports /sports", "Home /"]);
  assert.deepEqual(trailFor("/nba/LAL/x"), []);
});
