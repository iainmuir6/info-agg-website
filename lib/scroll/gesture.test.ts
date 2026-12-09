import assert from "node:assert/strict";
import { test } from "node:test";
import { dirFor, lockAxis, releaseSamples, resolveSwipe, settleMs, velocity } from "@/lib/scroll/gesture";

const any = () => true;

test("axis lock waits for the slop, then needs a clear lead", () => {
  assert.equal(lockAxis(5, 5), null);
  assert.equal(lockAxis(20, 2), "x");
  assert.equal(lockAxis(2, -20), "y");
  assert.equal(lockAxis(20, 18), null);
});

test("commits by distance", () => {
  assert.equal(resolveSwipe({ axis: "y", d: -170, v: 0, size: 800, canGo: any }), "down");
  assert.equal(resolveSwipe({ axis: "y", d: -150, v: 0, size: 800, canGo: any }), null);
});

test("commits by velocity only past 24px", () => {
  assert.equal(resolveSwipe({ axis: "x", d: -30, v: -0.8, size: 400, canGo: any }), "right");
  assert.equal(resolveSwipe({ axis: "x", d: -20, v: -0.8, size: 400, canGo: any }), null);
  // A flick back the other way does not commit.
  assert.equal(resolveSwipe({ axis: "x", d: -30, v: 0.8, size: 400, canGo: any }), null);
});

test("no neighbour, no commit", () => {
  assert.equal(resolveSwipe({ axis: "y", d: 400, v: 1, size: 800, canGo: (d) => d !== "up" }), null);
  assert.equal(resolveSwipe({ axis: null, d: 400, v: 1, size: 800, canGo: any }), null);
});

test("direction follows the content: finger up is the next item, finger left the next category", () => {
  assert.equal(dirFor("y", -10), "down");
  assert.equal(dirFor("y", 10), "up");
  assert.equal(dirFor("x", -10), "right");
  assert.equal(dirFor("x", 10), "left");
});

test("settle time and velocity", () => {
  assert.equal(settleMs(800, 800), 300);
  assert.equal(settleMs(10, 800), 160);
  assert.equal(settleMs(400, 800), 160);
  assert.equal(settleMs(600, 800), 225);
  assert.equal(velocity([{ x: 0, y: 0, t: 0 }, { x: 0, y: -50, t: 100 }], "y"), -0.5);
});

test("a drag that holds still before lifting has no release velocity", () => {
  const moves = [{ x: 0, y: 0, t: 0 }, { x: 0, y: -60, t: 16 }, { x: 0, y: -120, t: 32 }];
  assert.equal(velocity(releaseSamples(moves, { x: 0, y: -120, t: 400 }), "y"), 0);
  // A flick lifted straight away keeps its speed.
  assert.ok(velocity(releaseSamples(moves, { x: 0, y: -130, t: 40 }), "y") < -1);
});
