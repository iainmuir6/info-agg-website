import assert from "node:assert/strict";
import { test } from "node:test";
import {
  afterPage,
  appendPage,
  MAX_STALLED_PAGES,
  currentCard,
  initDeck,
  isCaughtUp,
  jump,
  leaveEmptyTail,
  neighbours,
  prependItem,
  readToCard,
  sessionFilter,
  shouldPrefetch,
  step,
  type DeckState,
} from "@/lib/scroll/deck";
import { openSession, type SeenMap } from "@/lib/scroll/seen";
import type { Category, CategoryList, Lists, ScrollItem } from "@/lib/scroll/types";

const item = (category: Category, key: string): ScrollItem => ({
  kind: "podcast",
  key,
  category,
  favorite: false,
  href: null,
  external: false,
  showId: key,
  name: key,
  imageUrl: null,
  episode: null,
});

const list = (cat: Category, keys: string[], extra: Partial<CategoryList> = {}): CategoryList => ({
  items: keys.map((k) => item(cat, k)),
  hasMore: false,
  status: "idle",
  ...extra,
});

const lists = (over: Partial<Lists> = {}): Lists => ({
  news: list("news", ["n1", "n2", "n3"]),
  games: list("games", ["g1", "g2"]),
  markets: list("markets", ["m1"]),
  media: list("media", ["v1"]),
  almanac: list("almanac", ["a1", "a2"]),
  ...over,
});

const at = (l: Lists, cat: Category, i: number): DeckState => ({
  lists: l,
  cat,
  index: { news: 0, games: 0, markets: 0, media: 0, almanac: 0, [cat]: i },
  caughtUp: false,
});

const key = (s: DeckState) => {
  const c = currentCard(s);
  return c.kind === "item" ? c.item.key : c.kind;
};

test("down and up move within a category", () => {
  const s = at(lists(), "news", 0);
  const d = step(s, "down", {}).state;
  assert.equal(key(d), "n2");
  assert.equal(key(step(d, "up", {}).state), "n1");
});

test("down at the end with more to come stays on a loading card and asks for a page", () => {
  const l = lists({ news: list("news", ["n1", "n2"], { hasMore: true }) });
  const r = step(at(l, "news", 1), "down", {});
  assert.equal(currentCard(r.state).kind, "loading");
  assert.deepEqual(r.effect, { load: "news" });
  // Rows that arrive land where the loading card was, so the deck advances by itself.
  const after = appendPage(r.state, "news", [item("news", "n3")], false);
  assert.equal(key(after), "n3");
});

test("down at the end with no more wraps to the next category's first unseen item", () => {
  const r = step(at(lists(), "news", 2), "down", { g1: 1 });
  assert.equal(r.state.cat, "games");
  assert.equal(key(r.state), "g2");
});

test("Almanac runs into Media, and Media (last, Iain 2026-12-09) wraps to News", () => {
  const a = step(at(lists(), "almanac", 1), "down", {});
  assert.equal(a.state.cat, "media");
  assert.equal(key(a.state), "v1");
  const r = step(at(lists(), "media", 0), "down", {});
  assert.equal(r.state.cat, "news");
  assert.equal(key(r.state), "n1");
});

test("up at the first item goes to the previous category's last item", () => {
  const r = step(at(lists(), "games", 0), "up", {});
  assert.equal(r.state.cat, "news");
  assert.equal(key(r.state), "n3");
});

test("left and right are cyclic, skip empty lists and keep each category's place", () => {
  const l = lists({ games: list("games", []) });
  let s = at(l, "news", 1);
  s = step(s, "right", {}).state;
  assert.equal(s.cat, "markets");
  s = step(s, "left", {}).state;
  assert.equal(key(s), "n2");
  s = step(s, "left", {}).state;
  assert.equal(s.cat, "media");
  assert.equal(step(s, "left", {}).state.cat, "almanac");
  assert.equal(step(s, "right", {}).state.cat, "news");
  assert.equal(jump(s, "games").state.cat, "media");
});

test("caught up only once every list is exhausted and every key seen", () => {
  const all: SeenMap = Object.fromEntries(["n1", "n2", "n3", "g1", "g2", "m1", "v1", "a1", "a2"].map((k) => [k, 1]));
  const s = at(lists(), "almanac", 1);
  assert.equal(isCaughtUp(s, all), true);
  assert.equal(isCaughtUp(s, { ...all, n2: undefined as unknown as number }), false);
  const more = at(lists({ news: list("news", ["n1"], { hasMore: true }) }), "almanac", 1);
  assert.equal(isCaughtUp(more, all), false);
  const r = step(s, "down", all);
  assert.equal(currentCard(r.state).kind, "caughtUp");
  // Down goes nowhere; up returns to the card it came from.
  assert.equal(neighbours(r.state, all).down, null);
  assert.equal(key(step(r.state, "up", all).state), "a2");
});

test("an error category blocks caught up and shows its error card", () => {
  const all: SeenMap = Object.fromEntries(["n1", "n2", "n3", "g1", "g2", "m1", "v1", "a1", "a2"].map((k) => [k, 1]));
  const l = lists({ markets: list("markets", [], { status: "error" }) });
  assert.equal(isCaughtUp(at(l, "games", 1), all), false);
  const r = step(at(l, "games", 1), "down", all);
  assert.equal(r.state.cat, "markets");
  assert.equal(currentCard(r.state).kind, "error");
});

test("appendPage dedupes by key and keeps order", () => {
  const s = appendPage(at(lists(), "news", 0), "news", [item("news", "n2"), item("news", "n4")], true);
  assert.deepEqual(s.lists.news.items.map((i) => i.key), ["n1", "n2", "n3", "n4"]);
  assert.equal(s.lists.news.hasMore, true);
});

test("the session filter keeps items seen this session and drops older ones", () => {
  const items = ["a", "b", "c"].map((k) => item("news", k));
  const kept = sessionFilter(items, { a: 50, b: 150 }, 100);
  assert.deepEqual(kept.map((i) => i.key), ["b", "c"]);
});

test("prefetch near a category's end", () => {
  const l = lists({ news: list("news", ["1", "2", "3", "4", "5"], { hasMore: true }) });
  assert.equal(shouldPrefetch(at(l, "news", 1)), false);
  assert.equal(shouldPrefetch(at(l, "news", 2)), true);
});

test("neighbours show the wrap target", () => {
  const n = neighbours(at(lists(), "news", 2), {});
  assert.equal(n.down?.kind === "item" && n.down.item.key, "g1");
  assert.equal(n.right?.kind === "item" && n.right.item.key, "g1");
  assert.equal(n.up?.kind === "item" && n.up.item.key, "n2");
});

test("an empty last page moves a waiting reader on, never back to the card they left", () => {
  const waiting = at(lists({ news: list("news", ["n1"], { hasMore: true, status: "loading" }) }), "news", 1);
  const seen: SeenMap = { n1: 1 };
  assert.equal(key(leaveEmptyTail(appendPage(waiting, "news", [], false), seen)), "g1");
  // Everything else seen too: All Caught Up.
  const all: SeenMap = { n1: 1, g1: 1, g2: 1, m1: 1, v1: 1, a1: 1, a2: 1 };
  const two = at(lists({ news: list("news", ["n1", "n2"], { hasMore: true, status: "loading" }) }), "news", 2);
  const caught = leaveEmptyTail(appendPage(two, "news", [], false), { ...all, n2: 1 });
  assert.equal(caught.caughtUp, true);
  // Up from there shows the last card once, then the one before it.
  const last = step(caught, "up", { ...all, n2: 1 }).state;
  assert.equal(key(last), "n2");
  assert.equal(key(step(last, "up", { ...all, n2: 1 }).state), "n1");
  // A new card lands where the reader waits, more to come keeps them waiting, and another category is untouched.
  assert.equal(key(leaveEmptyTail(appendPage(waiting, "news", [item("news", "n2")], false), seen)), "n2");
  assert.equal(key(leaveEmptyTail(appendPage(waiting, "news", [], true), seen)), "loading");
  assert.equal(key(leaveEmptyTail(appendPage({ ...waiting, cat: "games" }, "news", [], false), seen)), "g1");
});

test("initDeck opens on the first unseen item, restores a saved card, and opens caught up when nothing is left", () => {
  assert.equal(key(initDeck(lists(), { n1: 1 })), "n2");
  assert.equal(key(initDeck(lists(), {}, { cat: "games", key: "g2" })), "g2");
  // The saved card is gone, or an error card was showing: its category at the first unseen card.
  assert.equal(key(initDeck(lists(), { g1: 1 }, { cat: "games", key: "gone" })), "g2");
  assert.equal(key(initDeck(lists(), {}, { cat: "games", key: null })), "g1");
  // Nothing left to show there: the first category with something unseen.
  assert.equal(key(initDeck(lists(), { m1: 1 }, { cat: "markets", key: null })), "n1");
  const empty = lists({
    news: list("news", []),
    games: list("games", []),
    markets: list("markets", []),
    media: list("media", []),
    almanac: list("almanac", []),
  });
  assert.equal(initDeck(empty, {}).caughtUp, true);
});

test("All Caught Up over an empty deck goes nowhere, until a card arrives above it", () => {
  const empty = lists({ news: list("news", []), games: list("games", []), markets: list("markets", []), media: list("media", []), almanac: list("almanac", []) });
  const s = initDeck(empty, {});
  assert.deepEqual(neighbours(s, {}), { up: null, down: null, left: null, right: null });
  const arrived = prependItem(s, "almanac", item("almanac", "local"), {});
  assert.equal(key(step(arrived, "up", {}).state), "local");
});

test("after All Caught Up, a new session leads with what is new, not with the finished category's next page", () => {
  const seen: SeenMap = { n2: 500, v1: 510 };
  const paged = (cat: Category, keys: string[]) => ({ ...list(cat, keys, { hasMore: true }) });
  const { session, returning } = openSession({ startedAt: 400, cat: "media", key: null, caughtUp: true }, 900);
  const open = (l: Lists) => {
    const own = Object.fromEntries(
      Object.entries(l).map(([c, v]) => [c, { ...v, items: sessionFilter(v.items, seen, session.startedAt) }]),
    ) as Lists;
    return initDeck(own, seen, returning ? session : null);
  };
  assert.equal(key(open(lists({ news: paged("news", ["n1", "n2"]), media: paged("media", ["v1"]) }))), "n1");
});

test("pages of rows seen on an earlier visit keep paging until unseen rows arrive, never a false caught up", () => {
  const sessionStart = 1_000;
  const seen: SeenMap = {};
  // Seven pages of 20 seen before this session, then a page of unseen rows.
  const pages: string[][] = [];
  for (let p = 0; p < 7; p++) {
    const keys = Array.from({ length: 20 }, (_, i) => `old${p}-${i}`);
    for (const k of keys) seen[k] = 500;
    pages.push(keys);
  }
  pages.push(["new1", "new2"]);
  const empty = (c: Category) => list(c, []);
  let s: DeckState = at(
    { news: list("news", [], { hasMore: true }), games: empty("games"), markets: empty("markets"), media: empty("media"), almanac: empty("almanac") },
    "news",
    0,
  );
  let stalls = 0;
  let cursor = 0;
  while (shouldPrefetch(s) && cursor < pages.length) {
    const raw = pages[cursor].map((k) => item("news", k));
    cursor += 1;
    const r = afterPage(stalls, true, cursor < pages.length);
    stalls = r.stalls;
    s = appendPage(s, "news", sessionFilter(raw, seen, sessionStart), r.hasMore);
    assert.equal(isCaughtUp(s, seen), false);
  }
  assert.equal(cursor, pages.length);
  assert.equal(key(s), "new1");
});

test("a pager that stands still stops paging after the cap", () => {
  let r = { stalls: 0, hasMore: true };
  for (let i = 0; i < MAX_STALLED_PAGES - 1; i++) r = afterPage(r.stalls, false, true);
  assert.equal(r.hasMore, true);
  r = afterPage(r.stalls, false, true);
  assert.equal(r.hasMore, false);
  assert.deepEqual(afterPage(4, true, true), { stalls: 0, hasMore: true });
});

test("prependItem: a late card leads its category without moving the reader or breaking the count", () => {
  const l = lists();
  const local = item("almanac", "weather:local:2026-12-09");
  // On the Almanac: the same card stays on screen, one more in the count.
  const on = prependItem(at(l, "almanac", 1), "almanac", local, {});
  assert.equal(key(on), "a2");
  assert.equal(on.lists.almanac.items.length, 3);
  assert.equal(on.lists.almanac.items[0].key, "weather:local:2026-12-09");
  // Elsewhere, not yet into the Almanac: it opens on the new card.
  const away = prependItem(at(l, "news", 0), "almanac", local, {});
  assert.equal(away.index.almanac, 0);
  assert.equal(key(jump(away, "almanac").state), "weather:local:2026-12-09");
  // Elsewhere, having left the Almanac part way: that place is kept.
  const left = prependItem({ ...at(l, "news", 0), index: { ...at(l, "news", 0).index, almanac: 1 } }, "almanac", local, { a1: 1, a2: 2 });
  assert.equal(key(jump(left, "almanac").state), "a2");
  // Already seen today: it does not pull the reader back to it.
  const seenIt = prependItem(at(l, "news", 0), "almanac", local, { "weather:local:2026-12-09": 1 });
  assert.equal(key(jump(seenIt, "almanac").state), "a1");
  // Caught up from the Almanac: Up still returns to the card it came from.
  const caught = prependItem({ ...at(l, "almanac", 1), caughtUp: true }, "almanac", local, {});
  assert.equal(key(step(caught, "up", {}).state), "a2");
  // A key it already holds is a no-op; wrap from Markets reaches the new card first.
  assert.equal(prependItem(on, "almanac", local, {}), on);
  assert.equal(key(step(at(away.lists, "markets", 0), "down", {}).state), "weather:local:2026-12-09");
});

test("a saved card on a later page is read up to, and opens there", async () => {
  const pages = [["news:3", "news:4"], ["news:4", "news:5", "news:6"], ["news:7"]];
  let read = 0;
  const more = async () => ({ items: pages[read].map((k) => item("news", k)), hasMore: ++read < pages.length });
  const first = list("news", ["news:1", "news:2"], { hasMore: true });
  const r = await readToCard(first, "news:5", more);
  assert.deepEqual(r?.list.items.map((it) => it.key), ["news:1", "news:2", "news:3", "news:4", "news:5", "news:6"]);
  assert.equal(r?.list.hasMore, true);
  assert.equal(read, 2);
  assert.equal(key(initDeck(lists({ news: r!.list }), { "news:1": 1 }, { cat: "news", key: r!.key })), "news:5");
});

test("a card that is gone, or never pages in, is not found; a game is found in its new state", async () => {
  const more = async () => ({ items: [item("news", "news:2")], hasMore: false });
  const l = list("news", ["news:1"], { hasMore: true });
  assert.equal(await readToCard(l, "news:9", more), null);
  assert.equal(await readToCard(l, "news:9", async () => null), null);
  assert.equal(await readToCard(l, "quote:SPY:2026-12-30", async () => assert.fail("no read")), null);
  const games = list("games", ["game:a:live"], { hasMore: true });
  assert.equal((await readToCard(games, "game:a:pre", async () => assert.fail("no read")))?.key, "game:a:live");
});
