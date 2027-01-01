import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { backAfterSave, leaveMidSave, onRereadDue, rereadDone, rereadDue, startSave } from "@/lib/saved-change";

beforeEach(rereadDone);

test("Back reads the page again only after a save, and once", () => {
  assert.equal(backAfterSave(), false);
  startSave()();
  assert.equal(rereadDue(), false); // The page the save was made on stays as it is.
  assert.equal(backAfterSave(), true);
  assert.equal(rereadDue(), true); // Held until a refresh has run, across a page change or a lost signal.
  rereadDone();
  assert.equal(backAfterSave(), false);
});

test("Back during a save reads the page again once every save has ended", () => {
  let calls = 0;
  const off = onRereadDue(() => calls++);
  const first = startSave();
  const second = startSave();
  assert.equal(backAfterSave(), false); // Too soon: the read could miss the save.
  first();
  assert.equal(calls, 0);
  second();
  second();
  assert.equal(calls, 1);
  assert.equal(rereadDue(), true);
  off();
});

test("a page opened by a link during a save, or refreshed beside one, is read again after it", () => {
  const end = startSave();
  leaveMidSave();
  rereadDone();
  end();
  assert.equal(rereadDue(), true);
});
