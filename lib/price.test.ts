import assert from "node:assert/strict";
import { test } from "node:test";
import { changeColor, formatPercent, formatPrice, quoteNumber } from "./price";

test("dollars for stocks, plain ratios for exchange rates", () => {
  assert.equal(formatPrice(123.456, "stock"), "$123.46");
  assert.equal(formatPrice("0.86281", "forex"), "0.8628");
  assert.equal(formatPrice(151.204, "forex"), "151.20");
  assert.equal(formatPrice(4, "commodity"), "$4.00");
});

test("a missing number is a dash in a neutral color, never NaN or zero", () => {
  for (const v of [null, undefined, "", "abc", NaN]) {
    assert.equal(quoteNumber(v), null);
    assert.equal(formatPrice(v, "stock"), "—");
    assert.equal(formatPercent(v), "—");
    assert.equal(changeColor(v), "hsl(var(--muted-foreground))");
  }
});

test("percent carries its sign", () => {
  assert.equal(formatPercent(1.2), "+1.20%");
  assert.equal(formatPercent("-0.451"), "-0.45%");
  assert.equal(formatPercent(0), "+0.00%");
});
