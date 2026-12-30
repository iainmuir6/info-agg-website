import assert from "node:assert/strict";
import { test } from "node:test";
import { easternDayKey } from "@/lib/format-date";
import { clockLabel, countdownLabel, rangeBar } from "@/lib/scroll/almanac";

test("countdown: Today, Tomorrow, In N Days; past dates have none", () => {
  assert.equal(countdownLabel("2026-12-09", "2026-12-09"), "Today");
  assert.equal(countdownLabel("2026-12-10", "2026-12-09"), "Tomorrow");
  assert.equal(countdownLabel("2026-12-25", "2026-12-09"), "In 16 Days");
  assert.equal(countdownLabel("2027-01-01", "2026-12-09"), "In 23 Days");
  assert.equal(countdownLabel("2026-12-08", "2026-12-09"), null);
  assert.equal(countdownLabel("soon", "2026-12-09"), null);
});

test("countdown: a clock change in between is still whole days, and the day is the Eastern one", () => {
  assert.equal(countdownLabel("2026-11-02", "2026-11-01"), "Tomorrow"); // 25-hour day
  assert.equal(countdownLabel("2026-11-11", "2026-10-31"), "In 11 Days");
  assert.equal(countdownLabel("2027-03-15", "2027-03-14"), "Tomorrow"); // 23-hour day
  // 11:30pm on Christmas Eve in New York is already the 25th in UTC.
  assert.equal(countdownLabel("2026-12-25", easternDayKey("2026-12-25T04:30:00Z")), "Tomorrow");
  assert.equal(countdownLabel("2026-12-25", easternDayKey("2026-12-25T05:30:00Z")), "Today");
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
