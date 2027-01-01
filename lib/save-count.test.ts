import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { countSave, parseSaves, SAVES_COOKIE } from "@/lib/save-count";

/** A cookie jar as `document.cookie` behaves: a write sets one cookie, a read lists them all. */
function jar(accepts: boolean) {
  const held = new Map([["theme", "dark"]]);
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      get cookie() {
        return [...held].map(([k, v]) => `${k}=${v}`).join("; ");
      },
      set cookie(line: string) {
        const [k, v] = line.split(";")[0].split("=");
        if (accepts) held.set(k, v);
      },
    },
  });
  return () => parseSaves(held.get(SAVES_COOKIE));
}
afterEach(() => void Reflect.deleteProperty(globalThis, "document"));

test("a read begun before the latest save counts lower than it, one begun after does not", () => {
  const readBegins = jar(true);
  const first = countSave();
  const before = readBegins();
  const second = countSave();
  assert.ok(before >= first && before < second);
  assert.ok(readBegins() >= second);
});

test("with the cookie refused, no read is ever taken for an old one", () => {
  const readBegins = jar(false);
  assert.ok(readBegins() >= countSave());
});
