import assert from "node:assert/strict";
import { test } from "node:test";
import { bubbleInitials } from "./initials";

test("first and last word, or the email", () => {
  assert.equal(bubbleInitials("ada king lovelace", "x@y.z"), "AL");
  assert.equal(bubbleInitials("Ada", "x@y.z"), "A");
  assert.equal(bubbleInitials(undefined, "xy@z.z"), "XY");
  assert.equal(bubbleInitials(undefined, undefined), "??");
});

test("an emoji stays whole, and a name of only emoji gives way to the email", () => {
  assert.equal(bubbleInitials("👩‍🚀 Ada", "x@y.z"), "👩‍🚀A");
  assert.equal(bubbleInitials("🎉", "x@y.z"), "X");
});
