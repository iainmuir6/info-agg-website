import assert from "node:assert/strict";
import { test } from "node:test";
import { isPlaceholder } from "@/lib/scroll/queries";
import type { SportsTickerItem } from "@/lib/sports-ticker";

const side = (name: string, abbr = name.slice(0, 3).toUpperCase()) => ({ name, abbr, logo: null, score: null });
const game = (away: string, home: string) => ({ id: "1", away: side(away), home: side(home) }) as unknown as SportsTickerItem;

test("a TBD vs TBD bracket slot is a placeholder and leaves the deck (Iain, 2026-12-09)", () => {
  assert.equal(isPlaceholder(game("TBD", "TBD")), true);
  assert.equal(isPlaceholder(game("Knicks", "TBD")), true);
  assert.equal(isPlaceholder(game("Knicks", "Celtics")), false);
});
