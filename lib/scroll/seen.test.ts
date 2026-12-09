import assert from "node:assert/strict";
import { test } from "node:test";
import {
  djb2,
  parseSeen,
  parseSession,
  pruneSeen,
  seenKey,
  seenStorageKey,
  SEEN_CAP,
  SEEN_MAX_AGE_MS,
  serializeSeen,
} from "@/lib/scroll/seen";

test("round trip", () => {
  const map = { "news:1": 100, "video:x": 200 };
  assert.deepEqual(parseSeen(serializeSeen(map)), map);
  assert.equal(seenStorageKey("u1"), "info-agg:scroll:seen:v1:u1");
});

test("corrupt, empty or wrong-version input reads as nothing seen", () => {
  assert.deepEqual(parseSeen(null), {});
  assert.deepEqual(parseSeen("{not json"), {});
  assert.deepEqual(parseSeen(JSON.stringify({ v: 2, seen: { a: 1 } })), {});
  assert.deepEqual(parseSeen(JSON.stringify({ v: 1, seen: { a: "x", b: 2 } })), { b: 2 });
  assert.equal(parseSession("nope"), null);
  assert.deepEqual(parseSession(JSON.stringify({ startedAt: 5, cat: "news", key: "news:1" })), {
    startedAt: 5,
    cat: "news",
    key: "news:1",
  });
});

test("pruning drops old entries and keeps the newest up to the cap", () => {
  const now = 10 * SEEN_MAX_AGE_MS;
  assert.deepEqual(pruneSeen({ old: now - SEEN_MAX_AGE_MS - 1, fresh: now - 1 }, now), { fresh: now - 1 });
  const big = Object.fromEntries(Array.from({ length: SEEN_CAP + 10 }, (_, i) => [`k${i}`, now - i]));
  const pruned = pruneSeen(big, now);
  assert.equal(Object.keys(pruned).length, SEEN_CAP);
  assert.ok("k0" in pruned);
  assert.ok(!(`k${SEEN_CAP + 9}` in pruned));
});

test("key builders", () => {
  assert.equal(seenKey.game("g", "scheduled"), "game:g:pre");
  assert.equal(seenKey.game("g", "live"), "game:g:live");
  assert.equal(seenKey.game("g", "final"), "game:g:final");
  // 02:00 UTC Dec 9 is still Dec 8 in New York.
  assert.equal(seenKey.quote("aapl", "2026-12-09T02:00:00Z"), "quote:AAPL:2026-12-08");
  assert.equal(seenKey.indices("2026-12-09T02:00:00Z"), "indices:2026-12-08");
  assert.equal(seenKey.indices("2026-12-09T21:00:00Z"), "indices:2026-12-09");
  assert.equal(seenKey.marketStory("market", "1"), "mnews:1");
  assert.equal(seenKey.marketStory("company", "1"), "cnews:1");
  assert.equal(seenKey.fact("Bananas are berries."), seenKey.fact("Bananas are berries."));
  assert.notEqual(djb2("a"), djb2("b"));
  assert.equal(djb2("hello"), "4bj995"); // stable across releases: changing the hash would unsee every fact
});
