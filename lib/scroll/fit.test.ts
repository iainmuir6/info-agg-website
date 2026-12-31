import assert from "node:assert/strict";
import { test } from "node:test";
import { storyFontCss, storySizes, storySizesShort } from "@/lib/scroll/fit";

test("short headline and abstract keep the full sizes", () => {
  assert.deepEqual(storySizes(50, 120), { head: 32, body: 16 });
});

test("long headline plus long abstract shrink together, never below the floor", () => {
  const short = storySizes(140, 150);
  const long = storySizes(140, 450);
  assert.ok(long.head < short.head && long.body < short.body);
  assert.ok(long.body >= 10 && long.head >= 14);
  // The ratio between them holds while neither is at its floor.
  assert.ok(Math.abs(long.head / long.body - short.head / short.body) < 0.05);
  const huge = storySizes(200, 5000);
  assert.deepEqual(huge, { head: 14, body: 10 });
});

test("reserved rows (ticker chips) leave less room", () => {
  assert.ok(storySizes(120, 400, 40).body < storySizes(120, 400).body);
});

test("a short stage has its own sizes with a readable floor", () => {
  assert.deepEqual(storySizesShort(40, 60), { head: 32, body: 16 });
  assert.deepEqual(storySizesShort(200, 5000), { head: 16, body: 11 });
  assert.ok(storySizesShort(100, 300).body < storySizesShort(70, 150).body);
});

test("the CSS scales by the smaller of the width and height ratios, capped", () => {
  // Only a length times a number: a length times a length is invalid CSS and the browser drops the whole size.
  assert.equal(storyFontCss(16, 18), "min(18px, calc(min(100vw, 560px) * 0.04267), calc(100dvh * 0.02399))");
});
