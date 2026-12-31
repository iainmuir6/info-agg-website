import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_HOME_ORDER, homeSectionOrder } from "./home-sections";

test("no saved layout is the default order", () => {
  assert.deepEqual(homeSectionOrder(null), DEFAULT_HOME_ORDER);
  assert.deepEqual(homeSectionOrder([]), DEFAULT_HOME_ORDER);
});

test("a section missing from a saved layout goes after its default neighbor, not last", () => {
  const saved = [...DEFAULT_HOME_ORDER].reverse().filter((k) => k !== "etfs");
  const order = homeSectionOrder(saved);
  assert.equal(order.length, DEFAULT_HOME_ORDER.length);
  const before = DEFAULT_HOME_ORDER[DEFAULT_HOME_ORDER.indexOf("etfs") - 1];
  assert.equal(order.indexOf("etfs"), order.indexOf(before) + 1);
  // The rest keep the saved order.
  assert.deepEqual(order.filter((k) => k !== "etfs"), saved);
});

test("unknown and repeated keys are dropped, and a missing first section leads", () => {
  const order = homeSectionOrder(["gone", "sports", "sports"]);
  assert.equal(order.length, DEFAULT_HOME_ORDER.length);
  assert.equal(order[0], DEFAULT_HOME_ORDER[0]);
});
