import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeHasMore, mergeReady, sourcesToFetch, type MergeRow } from "@/lib/scroll/merge";

const row = (id: string, h: number, url = id): MergeRow => ({
  id,
  url,
  published_at: `2026-12-09T${String(h).padStart(2, "0")}:00:00+00:00`,
});

test("interleaves both sources newest first once both are exhausted", () => {
  const { emit } = mergeReady(
    {
      market: { buffer: [row("m1", 10), row("m2", 6)], done: true, cursorTs: row("m2", 6).published_at },
      company: { buffer: [row("c1", 8), row("c2", 4)], done: true, cursorTs: row("c2", 4).published_at },
    },
    new Set(),
  );
  assert.deepEqual(emit.map((r) => r.id), ["m1", "c1", "m2", "c2"]);
});

test("holds back rows older than a source that still has more", () => {
  const { emit, sources } = mergeReady(
    {
      market: { buffer: [row("m1", 10), row("m2", 2)], done: true, cursorTs: row("m2", 2).published_at },
      company: { buffer: [row("c1", 8), row("c2", 5)], done: false, cursorTs: row("c2", 5).published_at },
    },
    new Set(),
  );
  assert.deepEqual(emit.map((r) => r.id), ["m1", "c1", "c2"]);
  assert.deepEqual(sources.market.buffer.map((r) => r.id), ["m2"]);
  assert.equal(mergeHasMore(sources), true);
});

test("dedupes by url, against itself and what was already shown", () => {
  const { emit } = mergeReady(
    {
      market: { buffer: [row("m1", 10, "u1"), row("m2", 6, "u2")], done: true, cursorTs: null },
      company: { buffer: [row("c1", 8, "u1"), row("c2", 4, "fav")], done: true, cursorTs: null },
    },
    new Set(["fav"]),
  );
  assert.deepEqual(emit.map((r) => r.id), ["m1", "m2"]);
});

test("fetches the source holding the threshold back", () => {
  const s = {
    market: { buffer: [], done: false, cursorTs: row("m", 9).published_at },
    company: { buffer: [], done: false, cursorTs: row("c", 3).published_at },
  };
  assert.deepEqual(sourcesToFetch(s), ["market"]);
  assert.deepEqual(sourcesToFetch({ ...s, market: { ...s.market, done: true } }), ["company"]);
});
