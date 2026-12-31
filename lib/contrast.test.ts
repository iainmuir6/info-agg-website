import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accentText, blend, contrastRatio, DARK_SURFACE, hexToRgb, hslToRgb, readableOnDark, readableText } from "@/lib/contrast";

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

test("green and gold text tokens reach 4.5:1 on every surface of their theme", () => {
  const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
  const values = (name: string) =>
    [...css.matchAll(new RegExp(`--${name}: (\\d+) (\\d+)% (\\d+)%`, "g"))].map((m) => hslToRgb(+m[1], +m[2], +m[3]));
  // Page, card and the hover wash, light then dark.
  const surfaces = [[98, 100, 93], [4, 7, 12]].map((ls) => ls.map((l) => hslToRgb(0, 0, l)));
  for (const name of ["up-text", "gold-text"]) {
    const byTheme = values(name);
    assert.equal(byTheme.length, 2, name);
    byTheme.forEach((rgb, i) => surfaces[i].forEach((bg) => assert.ok(contrastRatio(rgb, bg) >= 4.5, `${name} ${i}`)));
  }
  assert.equal(accentText("hsl(45 93% 47%)"), "hsl(var(--gold-text))");
  assert.equal(accentText("hsl(40 90% 50%)"), "hsl(var(--gold-text))");
  assert.equal(accentText("hsl(25 95% 50%)"), "hsl(25 95% 50%)");
});

test("black or white reads on every shade of the average tile", () => {
  for (const hue of [142, 0]) {
    for (let l = 42; l <= 100; l += 1) {
      const bg = hslToRgb(hue, 65, l);
      assert.ok(contrastRatio(hexToRgb(readableText(bg) === "#000" ? "#000000" : "#ffffff"), bg) >= 4.5);
    }
  }
});
