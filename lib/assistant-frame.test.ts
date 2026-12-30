import assert from "node:assert/strict";
import { test } from "node:test";
import { ASSISTANT_FRAME_SCRIPT } from "./assistant-frame";

const ASSISTANT = "https://assistant.iamuir.com";

/** Runs the script the page runs, and says whether <html> was marked. */
function marked({ framed = true, ancestors, referrer = "" }: { framed?: boolean; ancestors?: string[]; referrer?: string }) {
  const marks: string[] = [];
  const win: { parent?: unknown } = {};
  win.parent = framed ? {} : win;
  const doc = { referrer, documentElement: { setAttribute: (name: string) => marks.push(name) } };
  new Function("window", "location", "document", ASSISTANT_FRAME_SCRIPT)(win, { ancestorOrigins: ancestors }, doc);
  return marks.includes("data-in-assistant");
}

test("Assistant as the parent marks the page", () => {
  assert.equal(marked({ ancestors: [ASSISTANT] }), true);
});

test("on its own, the page is never marked", () => {
  assert.equal(marked({ framed: false, ancestors: [], referrer: `${ASSISTANT}/apps` }), false);
});

test("another parent is not Assistant, even under Assistant or with its referrer", () => {
  assert.equal(marked({ ancestors: ["https://example.com", ASSISTANT], referrer: `${ASSISTANT}/` }), false);
});

test("a lookalike host is not Assistant", () => {
  assert.equal(marked({ ancestors: [`${ASSISTANT}.example.com`] }), false);
});

test("without ancestorOrigins the referrer decides", () => {
  assert.equal(marked({ referrer: `${ASSISTANT}/apps` }), true);
});

test("without either, nothing is marked", () => {
  assert.equal(marked({}), false);
});
