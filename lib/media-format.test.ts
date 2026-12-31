import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDuration, formatViews } from "@/lib/media-format";

test("formatViews abbreviates", () => {
  assert.equal(formatViews(null), null);
  assert.equal(formatViews(999), "999");
  assert.equal(formatViews(1_234), "1.2K");
  assert.equal(formatViews(999_949), "999.9K");
  assert.equal(formatViews(999_999), "1.0M");
  assert.equal(formatViews(999_999_999), "1.0B");
  assert.equal(formatViews(1_234_567), "1.2M");
  assert.equal(formatViews(2_500_000_000), "2.5B");
});

test("formatDuration reads ISO-8601", () => {
  assert.equal(formatDuration("PT1H2M3S"), "1:02:03");
  assert.equal(formatDuration("PT4M5S"), "4:05");
  assert.equal(formatDuration("PT45S"), "0:45");
  assert.equal(formatDuration("P1D"), null);
  assert.equal(formatDuration(null), null);
});
