import assert from "node:assert/strict";
import { test } from "node:test";
import { AXIS_GAP, axisWidth } from "@/lib/chart-axis";

test("short labels share one width, and a long one gets the room it needs", () => {
  assert.equal(axisWidth(["4.25%", "123.45"]), axisWidth([]));
  for (const label of ["4300.00", "95000.00", "100000.00"]) {
    assert.ok(axisWidth(["1.00", label]) - AXIS_GAP >= label.length * 6.02, label);
  }
});
