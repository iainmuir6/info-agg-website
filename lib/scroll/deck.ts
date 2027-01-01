// /scroll's navigation: where up, down, left and right go, when a category wraps into the next, and when every card
// has been seen. Pure (state in, state out) and fully tested in deck.test.ts; components/scroll/scroll-deck.tsx only
// renders it and runs the effects it asks for.
//
// A category's index may sit one past its last item: the "tail". The tail shows a LoadingCard while a page is coming
// (rows that arrive land exactly there, so the deck advances on its own) or an ErrorCard when the page failed.
import { keepForSession, type SeenMap } from "@/lib/scroll/seen";
import { CATEGORY_ORDER, type Category, type CategoryList, type Lists, type ScrollItem } from "@/lib/scroll/types";

export type Dir = "up" | "down" | "left" | "right";

export type DeckState = {
  lists: Lists;
  cat: Category;
  /** Where each category was left, so switching back returns there. */
  index: Record<Category, number>;
  /** The single All Caught Up card is showing. */
  caughtUp: boolean;
};

export type Card =
  | { kind: "item"; item: ScrollItem }
  | { kind: "loading"; cat: Category }
  | { kind: "error"; cat: Category }
  | { kind: "caughtUp" };

export type StepResult = { state: DeckState; effect?: { load: Category } };

export const cardKey = (c: Card): string =>
  c.kind === "item" ? c.item.key : c.kind === "caughtUp" ? "caught-up" : `${c.kind}:${c.cat}`;

/** A category with anything to show: items, a page on the way, or an error to retry. */
export const navigable = (l: CategoryList) => l.items.length > 0 || l.hasMore || l.status !== "idle";

/** The highest index a category can sit at: its tail while more may come or a page failed, else its last item. */
function maxIndex(l: CategoryList): number {
  const n = l.items.length;
  return l.hasMore || l.status !== "idle" ? n : Math.max(0, n - 1);
}
const clamp = (l: CategoryList, i: number) => Math.min(Math.max(0, i), maxIndex(l));

/** The next category in CATEGORY_ORDER with anything to show, cycling, ending with `from` itself. */
function adjacent(lists: Lists, from: Category, step: 1 | -1, includeSelf: boolean): Category | null {
  const at = CATEGORY_ORDER.indexOf(from);
  const n = CATEGORY_ORDER.length;
  for (let k = 1; k <= n; k++) {
    const c = CATEGORY_ORDER[(((at + step * k) % n) + n) % n];
    if (c === from && !includeSelf) return null;
    if (navigable(lists[c])) return c;
  }
  return null;
}

const firstUnseen = (l: CategoryList, seen: SeenMap) => {
  const i = l.items.findIndex((it) => seen[it.key] === undefined);
  return i === -1 ? null : i;
};

/** Every category has nothing more coming, none is loading or failed, and every item in every list has been seen. */
export function isCaughtUp(s: DeckState, seen: SeenMap): boolean {
  return CATEGORY_ORDER.every((c) => {
    const l = s.lists[c];
    return !l.hasMore && l.status === "idle" && l.items.every((it) => seen[it.key] !== undefined);
  });
}

export function currentCard(s: DeckState): Card {
  if (s.caughtUp) return { kind: "caughtUp" };
  const l = s.lists[s.cat];
  const i = s.index[s.cat];
  if (i < l.items.length) return { kind: "item", item: l.items[i] };
  if (l.status === "error") return { kind: "error", cat: s.cat };
  if (l.hasMore || l.status === "loading") return { kind: "loading", cat: s.cat };
  if (l.items.length > 0) return { kind: "item", item: l.items[l.items.length - 1] };
  return { kind: "caughtUp" };
}

const withIndex = (s: DeckState, cat: Category, i: number, caughtUp = false): DeckState => ({
  ...s,
  cat,
  caughtUp,
  index: { ...s.index, [cat]: i },
});

const loadIfTail = (s: DeckState): StepResult => {
  const l = s.lists[s.cat];
  const atTail = !s.caughtUp && s.index[s.cat] >= l.items.length;
  return atTail && l.hasMore && l.status === "idle" ? { state: s, effect: { load: s.cat } } : { state: s };
};

/** Past the end of a category: the next category's first unseen item, or All Caught Up once there is nothing left. */
function wrap(s: DeckState, seen: SeenMap): StepResult {
  if (isCaughtUp(s, seen)) {
    // Off an emptied tail and onto the last card, so up from All Caught Up shows that card once.
    return { state: withIndex(s, s.cat, clamp(s.lists[s.cat], s.index[s.cat]), true) };
  }
  const next = adjacent(s.lists, s.cat, 1, true);
  if (!next) return { state: s };
  const l = s.lists[next];
  const i = firstUnseen(l, seen) ?? (l.hasMore ? l.items.length : 0);
  return loadIfTail(withIndex(s, next, i));
}

export function step(s: DeckState, dir: Dir, seen: SeenMap): StepResult {
  const l = s.lists[s.cat];
  const n = l.items.length;
  const i = s.index[s.cat];

  if (dir === "down") {
    if (s.caughtUp) return { state: s };
    if (i < n - 1) return { state: withIndex(s, s.cat, i + 1) };
    if (i === n - 1 && (l.hasMore || l.status !== "idle")) return loadIfTail(withIndex(s, s.cat, n));
    return wrap(s, seen);
  }

  if (dir === "up") {
    // From All Caught Up, back to the card it came from, if it came from one.
    if (s.caughtUp && n > 0) return { state: { ...s, caughtUp: false } };
    if (i > 0) return { state: withIndex(s, s.cat, Math.min(i - 1, maxIndex(l))) };
    const prev = adjacent(s.lists, s.cat, -1, true);
    if (!prev || (prev === s.cat && n <= 1)) return { state: s };
    const pl = s.lists[prev];
    return loadIfTail(withIndex(s, prev, Math.max(0, pl.items.length - 1)));
  }

  const to = adjacent(s.lists, s.cat, dir === "right" ? 1 : -1, false);
  if (!to) return { state: s.caughtUp && n > 0 ? { ...s, caughtUp: false } : s };
  return loadIfTail(withIndex(s, to, clamp(s.lists[to], s.index[to])));
}

/** A category tab: straight to that category, where it was left. */
export function jump(s: DeckState, cat: Category): StepResult {
  if (!navigable(s.lists[cat])) return { state: s };
  return loadIfTail(withIndex(s, cat, clamp(s.lists[cat], s.index[cat])));
}

const samePlace = (a: DeckState, b: DeckState) =>
  a.cat === b.cat && a.caughtUp === b.caughtUp && a.index[a.cat] === b.index[b.cat];

/** The cards a swipe would reveal, by the same rules as `step` (so a wrap shows the next category's card sliding in).
 *  Null where a swipe goes nowhere. */
export function neighbours(s: DeckState, seen: SeenMap): Record<Dir, Card | null> {
  const out = {} as Record<Dir, Card | null>;
  for (const d of ["up", "down", "left", "right"] as Dir[]) {
    const r = step(s, d, seen).state;
    out[d] = samePlace(r, s) ? null : currentCard(r);
  }
  return out;
}

/** Pages in a row whose pager did not move before a category stops asking for more. */
export const MAX_STALLED_PAGES = 5;

/** After a page: a pager that advanced is progress even when every row on the page was seen on an earlier visit (or
 *  already shown), so only a pager that stood still counts toward the stop. */
export function afterPage(stalls: number, advanced: boolean, pageHasMore: boolean): { stalls: number; hasMore: boolean } {
  const next = advanced ? 0 : stalls + 1;
  return { stalls: next, hasMore: pageHasMore && next < MAX_STALLED_PAGES };
}

/** Near a category's end with more to come and nothing in flight: fetch the next page now. */
export function shouldPrefetch(s: DeckState): boolean {
  const l = s.lists[s.cat];
  return !s.caughtUp && s.index[s.cat] >= l.items.length - 3 && l.hasMore && l.status === "idle";
}

/** Adds a page to a category, skipping keys it already holds, and marks it idle. */
export function appendPage(s: DeckState, cat: Category, items: ScrollItem[], hasMore: boolean): DeckState {
  const l = s.lists[cat];
  const have = new Set(l.items.map((it) => it.key));
  const fresh = items.filter((it) => (have.has(it.key) ? false : (have.add(it.key), true)));
  return { ...s, lists: { ...s.lists, [cat]: { items: [...l.items, ...fresh], hasMore, status: "idle" } } };
}

/** After a page: a reader waiting on the loading card, with nothing new on a last page, moves on by the rule for
 *  swiping past the end, so the card they just left never shows twice. */
export function leaveEmptyTail(s: DeckState, seen: SeenMap): DeckState {
  const l = s.lists[s.cat];
  const stranded = !s.caughtUp && s.index[s.cat] >= l.items.length && !l.hasMore && l.status === "idle";
  return stranded ? wrap(s, seen).state : s;
}

/** Puts a card that arrived after first paint (the My Location weather) at the top of a category without moving the
 *  reader: on that category (or caught up from it) the index shifts with the cards, so the same card stays on screen.
 *  Elsewhere a reader who has not moved past the category's opening card will open on the new one; one who has keeps
 *  their place. A key the list already holds is a no-op. */
export function prependItem(s: DeckState, cat: Category, item: ScrollItem, seen: SeenMap): DeckState {
  const l = s.lists[cat];
  if (l.items.some((it) => it.key === item.key)) return s;
  const old = s.index[cat];
  const opening = firstUnseen(l, seen) ?? (l.hasMore ? l.items.length : 0);
  const toNew = s.cat !== cat && seen[item.key] === undefined && old === opening;
  return {
    ...s,
    lists: { ...s.lists, [cat]: { ...l, items: [item, ...l.items] } },
    index: { ...s.index, [cat]: toNew ? 0 : old + 1 },
  };
}

export function setStatus(s: DeckState, cat: Category, status: CategoryList["status"], hasMore?: boolean): DeckState {
  const l = s.lists[cat];
  return { ...s, lists: { ...s.lists, [cat]: { ...l, status, hasMore: hasMore ?? l.hasMore } } };
}

/** Drops items seen on an earlier visit (before `sessionStart`); items seen this session stay, so Back from a detail
 *  page still finds them. */
export function sessionFilter(items: ScrollItem[], seen: SeenMap, sessionStart: number): ScrollItem[] {
  return items.filter((it) => keepForSession(it.key, seen, sessionStart));
}

/** Cards that page in after the first page; any other card is either on the first page or gone. */
const PAGED = /^(news|game|mnews|cnews|video):/;
/** A game's key carries its state, so a game that went live or final while the reader was away is found by its id. */
const placeOf = (key: string) => key.replace(/^(game:.+):[a-z]+$/, "$1");

/** Reads on through a category until it holds the saved card, so a deck read again opens where the reader was however
 *  far in that was. `more` returns the category's next page, already filtered for the session, or null to stop. Gives
 *  back the category's list and the card's key now, or null when the card is not there to be found. */
export async function readToCard(
  list: CategoryList,
  key: string,
  more: () => Promise<{ items: ScrollItem[]; hasMore: boolean } | null>,
): Promise<{ list: CategoryList; key: string } | null> {
  const find = (items: ScrollItem[]) => items.find((it) => placeOf(it.key) === placeOf(key))?.key;
  let l = list;
  let found = find(l.items);
  while (!found && l.hasMore && l.status === "idle" && PAGED.test(key)) {
    const page = await more();
    if (!page) return null;
    const have = new Set(l.items.map((it) => it.key));
    l = { ...l, items: [...l.items, ...page.items.filter((it) => !have.has(it.key))], hasMore: page.hasMore };
    found = find(page.items);
  }
  return found ? { list: l, key: found } : null;
}

/** The opening position: the saved card if it is still loaded, else the saved category at its first unseen card (or its
 *  loading or error card) while it has one, else the first category with anything, at its first
 *  unseen item. Every list empty with nothing more to come opens on All Caught Up. */
export function initDeck(lists: Lists, seen: SeenMap, restore?: { cat: Category; key: string | null } | null): DeckState {
  const index = Object.fromEntries(
    CATEGORY_ORDER.map((c) => [c, firstUnseen(lists[c], seen) ?? (lists[c].hasMore ? lists[c].items.length : 0)]),
  ) as Record<Category, number>;
  const base: DeckState = { lists, cat: CATEGORY_ORDER[0], index, caughtUp: false };
  if (restore && navigable(lists[restore.cat])) {
    const at = restore.key ? lists[restore.cat].items.findIndex((it) => it.key === restore.key) : -1;
    if (at !== -1) return withIndex(base, restore.cat, at);
    const l = lists[restore.cat];
    if (firstUnseen(l, seen) !== null || l.hasMore || l.status !== "idle") return withIndex(base, restore.cat, index[restore.cat]);
  }
  const first = CATEGORY_ORDER.find((c) => navigable(lists[c]) && firstUnseen(lists[c], seen) !== null)
    ?? CATEGORY_ORDER.find((c) => navigable(lists[c]) && (lists[c].hasMore || lists[c].status !== "idle"))
    ?? CATEGORY_ORDER.find((c) => navigable(lists[c]));
  if (!first || isCaughtUp(base, seen)) return { ...base, caughtUp: true };
  return { ...base, cat: first };
}
