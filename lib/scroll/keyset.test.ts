import assert from "node:assert/strict";
import { test } from "node:test";
import { cursorOf, newerThan, olderThan, olderThanNullsLast } from "@/lib/scroll/keyset";

const id = "0b6e1b52-0000-4000-8000-000000000001";

test("olderThan quotes the timestamp and keeps its microseconds", () => {
  assert.equal(
    olderThan("published_at", { ts: "2026-12-09 05:00:00.123456+00", id }),
    `published_at.lt."2026-12-09 05:00:00.123456+00",and(published_at.eq."2026-12-09 05:00:00.123456+00",id.lt.${id})`,
  );
});

test("newerThan runs the other way", () => {
  assert.equal(
    newerThan("game_date", { ts: "2026-12-09T23:30:00+00:00", id }),
    `game_date.gt."2026-12-09T23:30:00+00:00",and(game_date.eq."2026-12-09T23:30:00+00:00",id.gt.${id})`,
  );
});

test("olderThanNullsLast keeps the undated rows for the end, then pages them by id", () => {
  const ts = "2026-12-09T05:00:00+00:00";
  assert.equal(
    olderThanNullsLast("published_at", { ts, id }),
    `published_at.lt."${ts}",and(published_at.eq."${ts}",id.lt.${id}),published_at.is.null`,
  );
  assert.equal(olderThanNullsLast("published_at", { ts: null, id }), `and(published_at.is.null,id.lt.${id})`);
});

test("cursorOf takes the last row raw, or null", () => {
  assert.deepEqual(cursorOf([{ id: "a", t: "x" }, { id: "b", t: "2026-12-09T00:00:00.5+00:00" }], "t"), {
    ts: "2026-12-09T00:00:00.5+00:00",
    id: "b",
  });
  assert.equal(cursorOf([] as { id: string; t: string }[], "t"), null);
});
