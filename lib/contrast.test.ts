import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { blend, contrastRatio, DARK_SURFACE, hexToRgb, readableOnDark } from "@/lib/contrast";

test("every source label on the home page reaches 4.5:1 in the dark theme", () => {
  const page = readFileSync(join(process.cwd(), "app/(public)/page.tsx"), "utf8");
  const caps = [...page.matchAll(/\["(rgba\((\d+),\s*(\d+),\s*(\d+),0\.13\))",\s*"(#[0-9A-F]{6})"\]/g)];
  assert.ok(caps.length > 50);
  for (const [, bg, r, g, b, fg] of caps) {
    const surface = blend([r, g, b].map(Number), DARK_SURFACE, 0.13);
    assert.ok(contrastRatio(hexToRgb(readableOnDark(fg, bg)), surface) >= 4.5, fg);
  }
});

test("a color that already reads on dark is left alone", () => {
  assert.equal(readableOnDark("#FFB000", "rgba(255,176,0,0.13)"), "#ffb000");
});
