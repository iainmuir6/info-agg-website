import assert from "node:assert/strict";
import { test } from "node:test";
import { counted } from "./count";

test("one is singular; none and many are plural", () => {
  assert.equal(counted(1, "game"), "1 game");
  assert.equal(counted(0, "game"), "0 games");
  assert.equal(counted(2, "entry", "entries"), "2 entries");
  assert.equal(counted(1240, "article"), "1,240 articles");
});
