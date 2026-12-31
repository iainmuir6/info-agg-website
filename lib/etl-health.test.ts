import assert from "node:assert/strict";
import { test } from "node:test";
import { etlHealth } from "./etl-health";

const NOW = Date.parse("2026-12-30T12:00:00Z");
const ago = (min: number) => ({ finishedAt: new Date(NOW - min * 60_000).toISOString(), onlyFailures: false });

test("the age counts from the run's finish, not from when it was read", () => {
  assert.equal(etlHealth(ago(34), NOW).label, "Updated 34m ago");
  assert.equal(etlHealth(ago(34), NOW + 10 * 60_000).label, "Updated 44m ago");
  assert.equal(etlHealth(ago(300), NOW).age, "5h ago");
  assert.equal(etlHealth(ago(60 * 30), NOW).label, "Stale — 1d ago");
});

test("no run yet, and only failed runs", () => {
  assert.equal(etlHealth({ finishedAt: null, onlyFailures: false }, NOW).label, "No sync data");
  assert.equal(etlHealth({ finishedAt: null, onlyFailures: true }, NOW).label, "Stale");
});
