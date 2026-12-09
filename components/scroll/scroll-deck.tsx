"use client";

// The /scroll deck: one card on screen, up and down through a category, left and right between categories. Owns the
// deck state (lib/scroll/deck.ts does the deciding), the per-device seen store, pagination through the same queries the
// server ran, the keyboard, and the top bar. Only five cards are mounted: the current one and its four neighbours.
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CategoryTabRow, CategoryTabUnderline, categoryTabClass } from "@/components/category-tabs";
import { BackButton } from "@/components/shell/back-button";
import { ScrollCard, ScrollScreen, SkeletonCard } from "@/components/scroll/scroll-cards";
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
  navigable,
  neighbours,
  sessionFilter,
  setStatus,
  shouldPrefetch,
  step,
  type Card,
  type DeckState,
  type Dir,
} from "@/lib/scroll/deck";
import { fromFavoriteLists } from "@/lib/scroll/items";
import type { InitialDeck } from "@/lib/scroll/load";
import { fetchNextPage, fetchSparkline, type PageContext, type Pagers } from "@/lib/scroll/queries";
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
import { CATEGORY_ACCENT, CATEGORY_LABEL, CATEGORY_ORDER, type Category, type GameItem } from "@/lib/scroll/types";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const SEEN_WRITE_MS = 500;

/** Sparkline points by stock id, for the life of the tab. */
const sparkCache = new Map<string, number[]>();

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

export function ScrollDeck({ initial, userId }: { initial: InitialDeck; userId: string }) {
  const router = useRouter();
  const [deck, setDeck] = useState<DeckState | null>(null);
  const [seen, setSeen] = useState<SeenMap>({});
  const [, setSparkVersion] = useState(0);
  /** Bumped on every settle, so the tracks reset even when a step lands where it started. */
  const [settles, setSettles] = useState(0);

  const deckRef = useRef<DeckState | null>(null);
  const seenRef = useRef<SeenMap>({});
  const session = useRef<ScrollSession | null>(null);
  const pagers = useRef<Pagers>(initial.pagers);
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
    if (!s) {
      s = { startedAt: now, cat: "news", key: null };
      storage.set("session", SESSION_STORAGE_KEY, JSON.stringify(s));
    }
    session.current = s;
    const lists = { ...initial.lists };
    for (const c of CATEGORY_ORDER) {
      lists[c] = { ...lists[c], items: sessionFilter(lists[c].items, stored, s.startedAt) };
    }
    commit(initDeck(lists, stored, s.key ? { cat: s.cat, key: s.key } : null));
    stage.current?.focus({ preventScroll: true });
  }, [initial, userId, commit]);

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
        commit(appendPage(deckRef.current!, cat, fresh, r.hasMore));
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
      commit(r.state);
      setSettles((n) => n + 1);
      if (r.effect) void load(r.effect.load);
    },
    [commit, load],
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
    for (const c of cards) {
      if (c?.kind !== "item" || c.item.kind !== "quote") continue;
      const id = c.item.stockId;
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

  const renderCard = (card: Card, isCurrent: boolean) => (
    <ScrollCard
      card={card}
      current={isCurrent}
      linkRef={isCurrent ? (el: HTMLElement | null) => void (currentLink.current = el) : undefined}
      spark={card.kind === "item" && card.item.kind === "quote" ? (sparkCache.get(card.item.stockId) ?? null) : null}
      favoriteSides={favoriteSides}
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
  const live = deck && !deck.caughtUp && list ? `${CATEGORY_LABEL[cat]} ${Math.min(idx + 1, Math.max(list.items.length, 1))} of ${list.items.length}` : "";

  return (
    <ScrollScreen className="text-foreground select-none">
      <header className="shrink-0 border-b border-border">
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-border">
          <BackButton trail={trailFor("/scroll")} />
          <span className="text-[10px] font-mono tracking-widest uppercase tabular-nums text-muted-foreground">{counter}</span>
        </div>
        <CategoryTabRow>
          {CATEGORY_ORDER.map((c) => {
            const active = !!deck && !deck.caughtUp && deck.cat === c;
            const enabled = !!deck && navigable(deck.lists[c]);
            return (
              <button
                key={c}
                type="button"
                disabled={!enabled}
                aria-current={active ? "true" : undefined}
                onClick={() => {
                  const d = deckRef.current;
                  if (!d) return;
                  const r = jump({ ...d, caughtUp: false }, c);
                  fadeIn.current = reduceMotion.current;
                  commit(r.state);
                  if (r.effect) void load(r.effect.load);
                }}
                className={categoryTabClass(
                  active,
                  cn(
                    "min-h-11 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-40",
                    !active && "enabled:hover:text-foreground",
                  ),
                )}
                style={active ? { color: CATEGORY_ACCENT[c] } : undefined}
              >
                {CATEGORY_LABEL[c]}
                <CategoryTabUnderline accent={CATEGORY_ACCENT[c]} active={active} className="motion-reduce:transition-none" />
              </button>
            );
          })}
        </CategoryTabRow>
      </header>

      <div
        ref={stage}
        tabIndex={-1}
        aria-roledescription="carousel"
        className="relative flex-1 min-h-0 overflow-hidden outline-none [-webkit-touch-callout:none]"
        style={{ touchAction: "none" }}
        {...swipe.handlers}
      >
        <span className="sr-only" aria-live="polite">
          {live}
        </span>
        {!deck || !current ? (
          <SkeletonCard />
        ) : (
          <div ref={hTrack} className="absolute inset-0">
            {near?.left && (
              <div key={slotKey(near.left, hKeys)} aria-hidden inert className="absolute inset-0" style={{ transform: "translate3d(-100%, 0, 0)" }}>
                {renderCard(near.left, false)}
              </div>
            )}
            {near?.right && (
              <div key={slotKey(near.right, hKeys)} aria-hidden inert className="absolute inset-0" style={{ transform: "translate3d(100%, 0, 0)" }}>
                {renderCard(near.right, false)}
              </div>
            )}
            <div ref={vTrack} className="absolute inset-0">
              {near?.up && (
                <div key={slotKey(near.up, vKeys)} aria-hidden inert className="absolute inset-0" style={{ transform: "translate3d(0, -100%, 0)" }}>
                  {renderCard(near.up, false)}
                </div>
              )}
              <div key={slotKey(current, vKeys)} className="absolute inset-0">
                {renderCard(current, true)}
              </div>
              {near?.down && (
                <div key={slotKey(near.down, vKeys)} aria-hidden inert className="absolute inset-0" style={{ transform: "translate3d(0, 100%, 0)" }}>
                  {renderCard(near.down, false)}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </ScrollScreen>
  );
}
