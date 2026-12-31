import assert from "node:assert/strict";
import { test } from "node:test";
import { orValue } from "@/lib/supabase/read";

test("a filter value stays one value whatever it holds", () => {
  assert.equal(orValue("DAL"), '"DAL"');
  assert.equal(orValue("MIAMI (OH) REDHAWKS"), '"MIAMI (OH) REDHAWKS"');
  assert.equal(orValue('A "B", \\C'), '"A \\"B\\", \\\\C"');
});
