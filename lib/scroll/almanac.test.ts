import assert from "node:assert/strict";
import { test } from "node:test";
import { clockLabel, countdownLabel, rangeBar } from "@/lib/scroll/almanac";

test("countdown: Today, Tomorrow, In N Days; past dates have none", () => {
  assert.equal(countdownLabel("2026-12-09", "2026-12-09"), "Today");
  assert.equal(countdownLabel("2026-12-10", "2026-12-09"), "Tomorrow");
  assert.equal(countdownLabel("2026-12-25", "2026-12-09"), "In 16 Days");
  assert.equal(countdownLabel("2027-01-01", "2026-12-09"), "In 23 Days");
  assert.equal(countdownLabel("2026-12-08", "2026-12-09"), null);
  assert.equal(countdownLabel("soon", "2026-12-09"), null);
});

test("clock: 12-hour with AM and PM", () => {
  assert.equal(clockLabel("06:41:00"), "6:41 AM");
  assert.equal(clockLabel("19:52:00"), "7:52 PM");
  assert.equal(clockLabel("00:05:00"), "12:05 AM");
  assert.equal(clockLabel("12:00:00"), "12:00 PM");
  assert.equal(clockLabel(null), null);
  assert.equal(clockLabel("late"), null);
});

test("range bar: each day's span on the week's scale, clamped", () => {
  assert.deepEqual(rangeBar(40, 60, 30, 70), { from: 0.25, to: 0.75 });
  assert.deepEqual(rangeBar(20, 80, 30, 70), { from: 0, to: 1 });
  assert.equal(rangeBar(null, 60, 30, 70), null);
  assert.equal(rangeBar(40, 60, 50, 50), null);
});
