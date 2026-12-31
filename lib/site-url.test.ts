import assert from "node:assert/strict";
import { test } from "node:test";
import { isSafeAuthNextPath, withNext } from "@/lib/site-url";

test("isSafeAuthNextPath allows the signed-in pages", () => {
  for (const p of ["/", "/scroll", "/scroll/x", "/profile", "/dashboard/activity", "/auth/update-password", "/markets/NVDA", "/media", "/nba/LAL", "/eng.1/ARS"]) {
    assert.equal(isSafeAuthNextPath(p), true, p);
  }
});

test("withNext carries the destination, and the reset link's nested one stays safe", () => {
  assert.equal(withNext("/auth/sign-up", undefined), "/auth/sign-up");
  assert.equal(withNext("/auth/sign-up", "/profile"), "/auth/sign-up?next=%2Fprofile");
  assert.equal(isSafeAuthNextPath(withNext("/auth/update-password", "/profile")), true);
});

test("isSafeAuthNextPath refuses everything else", () => {
  for (const p of ["/scrollx", "//evil", "/auth/callback", "/auth/callback?next=/", "https://x", "/\\evil", "/news", "scroll", "/nbax", "//nba"]) {
    assert.equal(isSafeAuthNextPath(p), false, p);
  }
});
