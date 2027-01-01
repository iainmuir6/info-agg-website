"use client";

// The /scroll deck: one card on screen, up and down through a category, left and right between categories. Owns the
// deck state (lib/scroll/deck.ts does the deciding), the per-device seen store, pagination through the same queries the
// server ran, the keyboard, and the floating glass top bar. Only five cards are mounted: the current one and its four
// neighbours, each in a slot marked with its place (data-slot -1, 0, 1 on data-axis x or y) so use-swipe.ts and the
// "Scroll depth" CSS can give every card its depth.
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { categoryTabClass } from "@/components/category-tabs";
import { BackButton } from "@/components/shell/back-button";
import { cardLabel, Chrome, ScrollCard, ScrollScreen, SkeletonCard } from "@/components/scroll/scroll-cards";
import { useGameDetail } from "@/components/scroll/use-game-detail";
import { readCachedLocalWeather, useLocalWeather } from "@/components/use-local-weather";
import { useSwipe } from "@/components/scroll/use-swipe";
import { teamIsFavorite } from "@/lib/favorites";
import { trailFor } from "@/lib/nav";
import {
  afterPage,
  appendPage,
  cardKey,
  currentCard,
  initDeck,
  jump,
  leaveEmptyTail,
  navigable,
  neighbours,
  prependItem,
  readToCard,
  sessionFilter,
  setStatus,
  shouldPrefetch,
  step,
  type Card,
  type DeckState,
  type Dir,
} from "@/lib/scroll/deck";
import { fromFavoriteLists, localWeatherItem } from "@/lib/scroll/items";
import type { InitialDeck } from "@/lib/scroll/load";
import { fetchNextPage, fetchSparkline, type PageContext, type Pagers, type SparkPoint } from "@/lib/scroll/queries";
import {
  parseSeen,
  parseSession,
  pruneSeen,
  seenStorageKey,
  seenToday,
  serializeSeen,
  SESSION_STORAGE_KEY,
  type ScrollSession,
  type SeenMap,
} from "@/lib/scroll/seen";
import { CATEGORY_ACCENT, CATEGORY_LABEL, CATEGORY_ORDER, type Category, type GameItem, type ScrollItem } from "@/lib/scroll/types";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const SEEN_WRITE_MS = 500;
/** How long a deck read again may look for the reader's card before it opens without it. */
const RESTORE_MS = 5000;

/** Sparkline points by stock id, kept with the deck they were read for: Back to it finds them, a deck read again draws
 *  them anew beside its new prices. */
let sparks = { anchor: "", points: new Map<string, SparkPoint[]>() };
function sparksFor(anchor: string) {
  if (sparks.anchor !== anchor) sparks = { anchor, points: new Map() };
  return sparks.points;
}

const storage = {
  get(area: "local" | "session", key: string): string | null {
    try {
      return (area === "local" ? window.localStorage : window.sessionStorage).getItem(key);
    } catch {
      return null;
    }
  },
  set(area: "local" | "session", key: string, value: string) {
    try {
      (area === "local" ? window.localStorage : window.sessionStorage).setItem(key, value);
    } catch {
      // Private mode or a full quota: memory only.
    }
  },
};

const isTyping = (el: EventTarget | null) => {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable || !!el.closest("[data-back-menu]");
};

export function ScrollDeck({ initial: given, userId }: { initial: InitialDeck; userId: string | null }) {
  const router = useRouter();
  /** The deck this was mounted with. The page is keyed by the deck's anchor, so a refresh that hands the same cached deck
   *  over again is no news: placing it would put the lists back to page one under pagers that have moved on. */
  const [initial] = useState(given);
  const [sparkCache] = useState(() => sparksFor(initial.anchor));
  const [deck, setDeck] = useState<DeckState | null>(null);
  const [seen, setSeen] = useState<SeenMap>({});
  const [, setSparkVersion] = useState(0);
  /** Bumped on every settle, so the tracks reset even when a step lands where it started. */
  const [settles, setSettles] = useState(0);

  const deckRef = useRef<DeckState | null>(null);
  const seenRef = useRef<SeenMap>({});
  const session = useRef<ScrollSession | null>(null);
  /** A copy: the router hands the same deck object back on Back, which must still start at page one. */
  const pagers = useRef<Pagers>({ ...initial.pagers });
  const stalls = useRef<Record<Category, number>>({ news: 0, games: 0, markets: 0, media: 0, almanac: 0 });
  /** Categories whose first page failed on the server: Retry re-runs the page load, not a later page. */
  const firstPageFailed = useRef(new Set(CATEGORY_ORDER.filter((c) => initial.lists[c].status === "error")));
  const seenTimer = useRef<number | undefined>(undefined);
  const reduceMotion = useRef(false);
  const fadeIn = useRef(false);
  const focusWasIn = useRef(false);

  const stage = useRef<HTMLDivElement>(null);
  const vTrack = useRef<HTMLDivElement>(null);
  const hTrack = useRef<HTMLDivElement>(null);
  const currentLink = useRef<HTMLElement | null>(null);

  const ctx: PageContext = useMemo(
    () => ({ anchor: initial.anchor, favorites: initial.favorites, coreAndFavTickers: initial.coreAndFavTickers }),
    [initial],
  );
  const favorites = useMemo(() => fromFavoriteLists(initial.favorites), [initial.favorites]);
  const supabase = useMemo(() => createClient(), []);

  const commit = useCallback((next: DeckState) => {
    deckRef.current = next;
    setDeck(next);
  }, []);

  /* ── Seen store ─────────────────────────────────────────────────────── */

  const writeSeen = useCallback(() => {
    window.clearTimeout(seenTimer.current);
    seenTimer.current = undefined;
    storage.set("local", seenStorageKey(userId), serializeSeen(pruneSeen(seenRef.current, Date.now())));
  }, [userId]);

  const markSeen = useCallback(
    (key: string) => {
      if (seenRef.current[key] !== undefined) return;
      seenRef.current = { ...seenRef.current, [key]: Date.now() };
      setSeen(seenRef.current);
      window.clearTimeout(seenTimer.current);
      seenTimer.current = window.setTimeout(writeSeen, SEEN_WRITE_MS);
    },
    [writeSeen],
  );

  useEffect(() => {
    const flush = () => {
      if (seenTimer.current !== undefined) writeSeen();
    };
    const onVis = () => document.visibilityState === "hidden" && flush();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      flush();
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [writeSeen]);

  /* ── Mount: read the device's seen state and session, filter, place ── */

  useEffect(() => {
    const now = Date.now();
    const stored = pruneSeen(parseSeen(storage.get("local", seenStorageKey(userId))), now);
    seenRef.current = stored;
    // localStorage exists only in the browser, so the deck is placed after hydration, once, from the device's state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSeen(stored);
    let s = parseSession(storage.get("session", SESSION_STORAGE_KEY));
    const returning = s !== null;
    if (!s) {
      s = { startedAt: now, cat: "news", key: null };
      storage.set("session", SESSION_STORAGE_KEY, JSON.stringify(s));
    }
    session.current = s;
    const lists = { ...initial.lists };
    // A fresh My Location reading in this tab leads the Almanac from the start, so Back to it restores it. Signed in only.
    const local = userId ? readCachedLocalWeather(now) : null;
    if (local) lists.almanac = { ...lists.almanac, items: [localWeatherItem(local), ...lists.almanac.items] };
    for (const c of CATEGORY_ORDER) {
      lists[c] = { ...lists[c], items: sessionFilter(lists[c].items, stored, s.startedAt) };
    }
    const { cat, key, startedAt } = s;
    let open = true;
    const place = (at: { cat: Category; key: string | null } | null) => {
      if (!open) return;
      open = false;
      window.clearTimeout(late);
      commit(initDeck(lists, stored, at));
      stage.current?.focus({ preventScroll: true });
    };
    const asSaved = () => place(returning ? { cat, key } : null);
    const late = window.setTimeout(asSaved, RESTORE_MS);
    const stop = () => {
      open = false;
      window.clearTimeout(late);
    };
    if (!returning || !key || !lists[cat] || lists[cat].items.some((it) => it.key === key)) {
      asSaved();
      return stop;
    }
    // The saved card is on a later page (or a game whose state has changed): find it before opening, so the reader is
    // not sent back up the list.
    let pager: Pagers[Category] = initial.pagers[cat];
    readToCard(lists[cat], key, async () => {
      if (!open) return null;
      const page = await fetchNextPage(supabase, cat, pager, ctx);
      if (JSON.stringify(page.pager) === JSON.stringify(pager)) return null;
      pager = page.pager;
      return { items: sessionFilter(page.items, stored, startedAt), hasMore: page.hasMore };
    }).then(
      (r) => {
        if (!open) return;
        if (!r) return asSaved();
        lists[cat] = r.list;
        (pagers.current as Record<Category, unknown>)[cat] = pager;
        place({ cat, key: r.key });
      },
      (e) => {
        console.error(`[scroll] ${cat} place not restored:`, e);
        asSaved();
      },
    );
    return stop;
  }, [initial, userId, commit, supabase, ctx]);

  /* ── My Location weather: leads the Almanac when it arrives (Iain, 2026-12-09) ── */

  // Signed out, location is never asked for or used (Iain, 2026-12-28).
  const localWeather = useLocalWeather(userId !== null);
  /** A My Location card that arrived while the reader was in the Almanac: it joins on their next step, so the card on
   *  screen never shifts and a slide in flight is never reset under them. */
  const pendingLocal = useRef<ScrollItem | null>(null);
  const withPendingLocal = useCallback((s: DeckState): DeckState => {
    const item = pendingLocal.current;
    if (!item) return s;
    pendingLocal.current = null;
    return prependItem(s, "almanac", item, seenRef.current);
  }, []);
  const deckReady = deck !== null;
  useEffect(() => {
    const d = deckRef.current;
    if (!localWeather || !d) return;
    const item = localWeatherItem(localWeather);
    // Seen on an earlier visit today: left out, like every other card.
    if (sessionFilter([item], seenRef.current, session.current?.startedAt ?? 0).length === 0) return;
    if (d.cat === "almanac") {
      pendingLocal.current = item;
      return;
    }
    const next = prependItem(d, "almanac", item, seenRef.current);
    if (next !== d) commit(next);
  }, [localWeather, deckReady, commit]);

  /* ── Reduce Motion, re-read on change ───────────────────────────────── */

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const read = () => (reduceMotion.current = mq.matches);
    read();
    mq.addEventListener("change", read);
    return () => mq.removeEventListener("change", read);
  }, []);

  /* ── Pagination ─────────────────────────────────────────────────────── */

  const load = useCallback(
    async (cat: Category) => {
      const d = deckRef.current;
      if (!d || cat === "almanac") return;
      const l = d.lists[cat];
      if (!l.hasMore || l.status !== "idle") return;
      commit(setStatus(d, cat, "loading"));
      try {
        const before = pagers.current[cat];
        const page = await fetchNextPage(supabase, cat, before, ctx);
        (pagers.current as Record<Category, unknown>)[cat] = page.pager;
        const fresh = sessionFilter(page.items, seenRef.current, session.current?.startedAt ?? 0);
        // A page of rows seen on an earlier visit still moves the keyset; only a pager that stood still is a stall.
        // Appending an empty page leaves the deck near the end, so the prefetch effect asks for the next one at once.
        const r = afterPage(stalls.current[cat], JSON.stringify(page.pager) !== JSON.stringify(before), page.hasMore);
        stalls.current[cat] = r.stalls;
        commit(leaveEmptyTail(appendPage(deckRef.current!, cat, fresh, r.hasMore), seenRef.current));
      } catch (e) {
        console.error(`[scroll] ${cat} page failed:`, e);
        commit(setStatus(deckRef.current!, cat, "error"));
      }
    },
    [supabase, ctx, commit],
  );

  const retry = useCallback(
    (cat: Category) => {
      if (firstPageFailed.current.has(cat)) {
        router.refresh();
        return;
      }
      const d = deckRef.current;
      if (!d) return;
      deckRef.current = setStatus(d, cat, "idle", true);
      void load(cat);
    },
    [router, load],
  );

  /* ── Stepping ───────────────────────────────────────────────────────── */

  const near = useMemo(() => (deck ? neighbours(deck, seen) : null), [deck, seen]);
  const nearRef = useRef(near);
  // A layout effect, so a step queued mid-slide (flushed in the layout effect below) sees the new neighbours.
  useLayoutEffect(() => {
    nearRef.current = near;
  }, [near]);

  const canGo = useCallback((dir: Dir) => !!nearRef.current?.[dir], []);

  const onSettle = useCallback(
    (dir: Dir) => {
      const d = deckRef.current;
      if (!d) return;
      const r = step(d, dir, seenRef.current);
      // A horizontal step remounts the card that had focus, so remember whether the reader was in the deck.
      focusWasIn.current = !!stage.current?.contains(document.activeElement) && document.activeElement !== stage.current;
      fadeIn.current = reduceMotion.current;
      commit(withPendingLocal(r.state));
      setSettles((n) => n + 1);
      if (r.effect) void load(r.effect.load);
    },
    [commit, load, withPendingLocal],
  );

  const swipe = useSwipe({ stage, vTrack, hTrack, canGo, onSettle, reduceMotion });
  const { slide } = swipe;

  // In the same commit as the step: tracks back to 0 (or the Reduce Motion fade starts), then any queued step runs.
  useLayoutEffect(() => {
    if (!deck) return;
    swipe.reset();
    const h = hTrack.current;
    if (h && fadeIn.current) {
      fadeIn.current = false;
      h.style.transition = "none";
      h.style.opacity = "0";
      void h.offsetHeight;
      h.style.transition = "opacity 120ms ease-out";
      h.style.opacity = "1";
    }
    swipe.flush();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settles, deck?.cat, deck?.caughtUp, deck ? deck.index[deck.cat] : -1]);

  const current: Card | null = deck ? currentCard(deck) : null;
  const currentKey = current ? cardKey(current) : null;

  // Settled: record it seen, save the place, move focus along if it was in the deck, fetch ahead.
  useEffect(() => {
    if (!deck || !current) return;
    if (current.kind === "item") markSeen(current.item.key);
    if (session.current) {
      session.current = { ...session.current, cat: deck.cat, key: current.kind === "item" ? current.item.key : null };
      storage.set("session", SESSION_STORAGE_KEY, JSON.stringify(session.current));
    }
    if (focusWasIn.current) {
      focusWasIn.current = false;
      currentLink.current?.focus({ preventScroll: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentKey]);

  useEffect(() => {
    if (deck && shouldPrefetch(deck)) void load(deck.cat);
  }, [deck, load]);

  /* ── Sparklines: the current card and its vertical neighbours ───────── */

  useEffect(() => {
    if (!deck) return;
    const cards = [current, near?.up, near?.down];
    const ids: string[] = [];
    for (const c of cards) {
      if (c?.kind !== "item") continue;
      if (c.item.kind === "quote") ids.push(c.item.stockId);
      else if (c.item.kind === "indices") ids.push(...c.item.boxes.map((b) => b.stockId));
    }
    for (const id of ids) {
      if (sparkCache.has(id)) continue;
      sparkCache.set(id, []);
      fetchSparkline(supabase, id)
        .then((pts) => {
          sparkCache.set(id, pts);
          setSparkVersion((v) => v + 1);
        })
        .catch(() => sparkCache.delete(id));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentKey, near, supabase]);

  /* ── Game detail: the game on screen (polled while live) and its four neighbours (one fetch each) ── */

  const asGame = (c: Card | null | undefined): GameItem | null => (c?.kind === "item" && c.item.kind === "game" ? c.item : null);
  const gameDetailFor = useGameDetail(asGame(current), [asGame(near?.up), asGame(near?.down), asGame(near?.left), asGame(near?.right)]);

  /* ── Keyboard ───────────────────────────────────────────────────────── */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      const dir: Dir | null =
        e.key === "ArrowDown" ? "down" : e.key === "ArrowUp" ? "up" : e.key === "ArrowRight" ? "right" : e.key === "ArrowLeft" ? "left" : null;
      if (dir) {
        e.preventDefault();
        slide(dir);
        return;
      }
      if (e.key === "Enter") {
        const a = document.activeElement;
        // The focused card link opens itself; a focused control (a tab, Retry) does its own thing.
        if (a === currentLink.current || (a instanceof HTMLElement && a.closest("button, a, [role=link]"))) return;
        e.preventDefault();
        currentLink.current?.click();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [slide]);

  /* ── The tab bar's sliding underline ────────────────────────────────── */

  const tabRow = useRef<HTMLDivElement>(null);
  const tabLabels = useRef<Partial<Record<Category, HTMLSpanElement | null>>>({});
  const underline = useRef<HTMLSpanElement>(null);
  const underlinePlaced = useRef(false);
  const activeTab = deck && !deck.caughtUp ? deck.cat : null;

  /** Under the active tab's label: slides there on a change, jumps on the first placement and on a resize. */
  const placeUnderline = useCallback((cat: Category | null, animate: boolean) => {
    const bar = underline.current;
    const row = tabRow.current;
    if (!bar || !row) return;
    const label = cat ? tabLabels.current[cat] : null;
    if (!cat || !label) {
      bar.style.opacity = "0";
      return;
    }
    const r = row.getBoundingClientRect();
    const a = label.getBoundingClientRect();
    const ease = "360ms cubic-bezier(0.2, 0, 0, 1)";
    bar.style.transition =
      animate && underlinePlaced.current && !reduceMotion.current ? `transform ${ease}, width ${ease}, background-color 200ms, opacity 200ms` : "none";
    bar.style.width = `${a.width}px`;
    bar.style.transform = `translateX(${a.left - r.left}px)`;
    bar.style.backgroundColor = CATEGORY_ACCENT[cat];
    bar.style.opacity = "1";
    underlinePlaced.current = true;
  }, []);

  useLayoutEffect(() => {
    placeUnderline(activeTab, true);
  }, [activeTab, placeUnderline]);

  const activeTabRef = useRef(activeTab);
  useLayoutEffect(() => {
    activeTabRef.current = activeTab;
  });
  useEffect(() => {
    const row = tabRow.current;
    if (!row || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => placeUnderline(activeTabRef.current, false));
    ro.observe(row);
    for (const el of Object.values(tabLabels.current)) if (el) ro.observe(el);
    return () => ro.disconnect();
  }, [placeUnderline]);

  /* ── Render ─────────────────────────────────────────────────────────── */

  const favoriteSides = useCallback(
    (item: GameItem) => ({
      home: teamIsFavorite(favorites, item.game.leagueSlug, item.game.home.name),
      away: teamIsFavorite(favorites, item.game.leagueSlug, item.game.away.name),
    }),
    [favorites],
  );

  // Today's count for the All Caught Up card; re-read on each render, which only happens on a settle or a page.
  // eslint-disable-next-line react-hooks/purity
  const count = seenToday(seen, Date.now());

  // Read at render: setSparkVersion re-renders the deck when a sparkline lands.
  const sparkFor = (stockId: string) => sparkCache.get(stockId) ?? null;

  const renderCard = (card: Card, isCurrent: boolean) => (
    <ScrollCard
      card={card}
      current={isCurrent}
      linkRef={isCurrent ? (el: HTMLElement | null) => void (currentLink.current = el) : undefined}
      sparkFor={sparkFor}
      favoriteSides={favoriteSides}
      gameDetail={card.kind === "item" && card.item.kind === "game" ? gameDetailFor(card.item) : null}
      seenToday={count}
      onRetry={retry}
    />
  );

  // Keys within one track must differ; a two-category wrap can bring the same card in from both ends.
  const slotKey = (card: Card, taken: Set<string>) => {
    let k = cardKey(card);
    while (taken.has(k)) k += "#";
    taken.add(k);
    return k;
  };
  const vKeys = new Set<string>();
  const hKeys = new Set<string>();

  const cat = deck?.cat ?? "news";
  const list = deck?.lists[cat];
  const idx = deck ? deck.index[cat] : 0;
  const counter =
    deck && list && !deck.caughtUp && list.items.length > 0
      ? `${Math.min(idx + 1, list.items.length)} / ${list.items.length}${list.hasMore ? "+" : ""}`
      : "";
  // What a screen reader hears on each step: the card's own name, then its place.
  const live =
    !current || !list
      ? ""
      : current.kind === "caughtUp"
        ? "All Caught Up"
        : current.kind === "loading"
          ? `${CATEGORY_LABEL[cat]}, Loading`
          : current.kind === "error"
            ? `${CATEGORY_LABEL[cat]}, Failed To Load`
            : `${cardLabel(current.item)}, ${CATEGORY_LABEL[cat]} ${Math.min(idx + 1, list.items.length)} of ${list.items.length}`;

  return (
    <ScrollScreen className="select-none">
      <Chrome
        back={<BackButton trail={trailFor("/scroll")} />}
        counter={counter}
        tabs={
          <nav aria-label="Categories" className="scroll-glass pointer-events-auto relative w-full rounded-full px-1 sm:w-auto">
            <div ref={tabRow} className="relative flex items-stretch">
              {CATEGORY_ORDER.map((c) => {
                const active = activeTab === c;
                const enabled = !!deck && navigable(deck.lists[c]);
                return (
                  <button
                    key={c}
                    type="button"
                    disabled={!enabled}
                    aria-current={active ? "true" : undefined}
                    onClick={(e) => {
                      const d = deckRef.current;
                      if (!d) return;
                      // A tapped tab hands focus back to the deck, so the arrows that follow never ring it (Iain, 2026-12-09).
                      if (e.detail > 0) stage.current?.focus({ preventScroll: true });
                      const r = jump({ ...d, caughtUp: false }, c);
                      fadeIn.current = reduceMotion.current;
                      commit(withPendingLocal(r.state));
                      if (r.effect) void load(r.effect.load);
                    }}
                    className={categoryTabClass(
                      active,
                      cn(
                        "min-h-11 rounded-full !px-1 !py-0 !tracking-wider max-[359px]:!text-[10px] sm:!px-4 sm:!tracking-widest motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-40",
                        !active && "enabled:hover:text-foreground",
                        // The bright green is too light for small text on the light glass.
                        active && c === "markets" && "text-positive",
                      ),
                    )}
                    style={active && c !== "markets" ? { color: CATEGORY_ACCENT[c] } : undefined}
                  >
                    <span ref={(el) => void (tabLabels.current[c] = el)} className="inline-block">
                      {CATEGORY_LABEL[c]}
                    </span>
                  </button>
                );
              })}
              <span
                ref={underline}
                aria-hidden
                className="pointer-events-none absolute bottom-1.5 left-0 h-[3px] w-0 rounded-full opacity-0"
              />
            </div>
          </nav>
        }
      />

      <div
        ref={stage}
        tabIndex={-1}
        aria-roledescription="carousel"
        className="absolute inset-0 overflow-hidden outline-none [-webkit-touch-callout:none]"
        style={{ touchAction: "none" }}
        {...swipe.handlers}
      >
        {!deck || !current ? (
          <SkeletonCard />
        ) : (
          <div ref={hTrack} className="absolute inset-0">
            {near?.left && (
              <div key={slotKey(near.left, hKeys)} data-slot="-1" data-axis="x" aria-hidden inert className="absolute inset-0" style={{ transform: "translate3d(-100%, 0, 0)" }}>
                {renderCard(near.left, false)}
              </div>
            )}
            {near?.right && (
              <div key={slotKey(near.right, hKeys)} data-slot="1" data-axis="x" aria-hidden inert className="absolute inset-0" style={{ transform: "translate3d(100%, 0, 0)" }}>
                {renderCard(near.right, false)}
              </div>
            )}
            <div ref={vTrack} className="absolute inset-0">
              {near?.up && (
                <div key={slotKey(near.up, vKeys)} data-slot="-1" data-axis="y" aria-hidden inert className="absolute inset-0" style={{ transform: "translate3d(0, -100%, 0)" }}>
                  {renderCard(near.up, false)}
                </div>
              )}
              <div key={slotKey(current, vKeys)} data-slot="0" data-axis="y" className="absolute inset-0">
                {renderCard(current, true)}
              </div>
              {near?.down && (
                <div key={slotKey(near.down, vKeys)} data-slot="1" data-axis="y" aria-hidden inert className="absolute inset-0" style={{ transform: "translate3d(0, 100%, 0)" }}>
                  {renderCard(near.down, false)}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* For a screen reader, which takes the swipes for itself: the same steps as up and down. Outside the stage, so
          focus stays on the button and the live region names the card. Out of the tab order: the arrow keys do this. */}
      <div className="sr-only">
        <button type="button" tabIndex={-1} aria-disabled={!near?.up} onClick={() => slide("up")}>
          Previous
        </button>
        <button type="button" tabIndex={-1} aria-disabled={!near?.down} onClick={() => slide("down")}>
          Next
        </button>
        <span aria-live="polite">{live}</span>
      </div>
    </ScrollScreen>
  );
}
