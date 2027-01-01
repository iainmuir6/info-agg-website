import assert from "node:assert/strict";
import { test } from "node:test";
import { formatMonthDay, formatQuoteAsOf, formatQuoteDay, readingLabel } from "./format-date";

test("an exchange rate stamped midnight UTC shows its own day, not the evening before", () => {
  assert.equal(formatQuoteDay("2026-12-29T00:00:00+00:00", "forex"), "Dec 29");
  assert.equal(formatQuoteAsOf("2026-12-29T00:00:00+00:00", "forex", true), "Dec 29");
});

test("every other quote is an Eastern instant", () => {
  assert.equal(formatQuoteDay("2026-12-30T00:30:00+00:00", "crypto"), "Dec 29");
  assert.equal(formatQuoteAsOf("2026-12-29T21:00:00+00:00", "stock", true), "Dec 29, 4:00 PM EST");
});

test("On This Day is headed by the Eastern day its events were picked for", () => {
  assert.equal(formatMonthDay("2027-01-01T01:30:00+00:00"), "December 31");
});

test("a weekly series labels each reading by its day, a monthly or quarterly one by its month", () => {
  const weekly = ["2026-11-28", "2026-12-05", "2026-12-12"];
  assert.deepEqual(weekly.map(readingLabel(weekly)), ["Nov 28", "Dec 5", "Dec 12"]);
  const monthly = ["2025-12-01", "2026-01-01"];
  assert.deepEqual(monthly.map(readingLabel(monthly)), ["Dec '25", "Jan '26"]);
  assert.equal(readingLabel(["2026-07-01"])("2026-07-01"), "Jul '26");
});
