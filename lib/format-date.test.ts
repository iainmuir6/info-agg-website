import assert from "node:assert/strict";
import { test } from "node:test";
import { formatMonthDayUtc, formatQuoteAsOf, formatQuoteDay } from "./format-date";

test("an exchange rate stamped midnight UTC shows its own day, not the evening before", () => {
  assert.equal(formatQuoteDay("2026-12-29T00:00:00+00:00", "forex"), "Dec 29");
  assert.equal(formatQuoteAsOf("2026-12-29T00:00:00+00:00", "forex", true), "Dec 29");
});

test("every other quote is an Eastern instant", () => {
  assert.equal(formatQuoteDay("2026-12-30T00:30:00+00:00", "crypto"), "Dec 29");
  assert.equal(formatQuoteAsOf("2026-12-29T21:00:00+00:00", "stock", true), "Dec 29, 4:00 PM EST");
});

test("On This Day is headed by the UTC day its events were picked for", () => {
  assert.equal(formatMonthDayUtc("2027-01-01T01:30:00+00:00"), "January 1");
});
