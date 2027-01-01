import assert from "node:assert/strict";
import { test } from "node:test";
import { completeOnly, orPartial, PartialAnswer, type Answer } from "@/lib/complete-only";

/** A cache like unstable_cache: stores what the read returns, and on a throw serves its old copy when it has one. */
function cacheOver(read: (id: string) => Promise<string[]>) {
  const stored = new Map<string, string[]>();
  return {
    stored,
    /** Every call finds the entry stale. */
    get: async (id: string) => {
      const old = stored.get(id);
      try {
        const fresh = await read(id);
        stored.set(id, fresh);
        return fresh;
      } catch (e) {
        if (old) return old;
        throw e;
      }
    },
  };
}

function setup() {
  let clock = 0;
  let reads = 0;
  let next: Answer<string[]> = { value: [], complete: true };
  const cache = cacheOver(completeOnly(async () => (reads++, next), 1_000, () => clock));
  return {
    get: orPartial(cache.get),
    stored: cache.stored,
    reads: () => reads,
    answers: (a: Answer<string[]>) => (next = a),
    wait: (ms: number) => (clock += ms),
  };
}

test("a partial answer is shown but never stored, and is not asked for again until the wait is over", async () => {
  const s = setup();
  s.answers({ value: ["a"], complete: false });
  assert.deepEqual(await s.get("x"), ["a"]);
  assert.equal(s.stored.size, 0);
  s.answers({ value: ["a", "b"], complete: true });
  assert.deepEqual(await s.get("x"), ["a"]);
  assert.equal(s.reads(), 1);
  s.wait(1_000);
  assert.deepEqual(await s.get("x"), ["a", "b"]);
  assert.equal(s.reads(), 2);
  assert.deepEqual(s.stored.get("x"), ["a", "b"]);
});

test("a failure leaves the last good copy on show", async () => {
  const s = setup();
  s.answers({ value: ["a", "b"], complete: true });
  await s.get("x");
  s.answers({ value: [], complete: false });
  assert.deepEqual(await s.get("x"), ["a", "b"]);
  assert.deepEqual(await s.get("x"), ["a", "b"]);
  assert.equal(s.reads(), 2);
  assert.deepEqual(s.stored.get("x"), ["a", "b"]);
});

test("another list is read on its own, and requests during a read share it", async () => {
  let reads = 0;
  const read = completeOnly(async (id: string) => (reads++, { value: id, complete: id !== "bad" }), 1_000, () => 0);
  await assert.rejects(read("bad"), PartialAnswer);
  assert.deepEqual(await Promise.all([read("good"), read("good")]), ["good", "good"]);
  assert.equal(reads, 2);
  // A whole answer is the cache's to keep: the next call reads again.
  await read("good");
  assert.equal(reads, 3);
});

test("a read that throws is an error, not an answer", async () => {
  const read = orPartial(completeOnly(async (): Promise<Answer<string>> => Promise.reject(new Error("down")), 1_000, () => 0));
  await assert.rejects(read(), /down/);
});
