"use client";

// Live ESPN detail for /scroll's Games cards (Iain, 2026-12-09). Data and polling only; the card draws it.
//  - The live game on screen polls GET /api/games/[league]/[event] every 15s, paused while the document is hidden
//    and stopped when the card leaves the screen or the game goes final.
//  - A final game is fetched once and kept for the session; an upcoming game is fetched once (no polling).
//  - The cards one swipe away get their one fetch ahead of time (never a poll), so a final card settles complete.
//  - A failed fetch leaves the card on its scoreboard view; a final or upcoming game retries after a minute.
import { useCallback, useEffect, useRef, useState } from "react";
import type { GameDetail } from "@/lib/espn-summary";
import type { GameItem } from "@/lib/scroll/types";

export const GAME_POLL_MS = 15_000;
const RETRY_MS = 60_000;

type Entry = { detail: GameDetail | null; at: number; failedAt: number | null; inFlight: boolean };

/** Detail by `league/event`, for the life of the tab. */
const cache = new Map<string, Entry>();

const keyOf = (item: GameItem) => (item.eventId ? `${item.game.leagueSlug}/${item.eventId}` : null);

async function load(key: string, signal?: AbortSignal): Promise<boolean> {
  const prev = cache.get(key);
  if (prev?.inFlight) return false;
  cache.set(key, { detail: prev?.detail ?? null, at: prev?.at ?? 0, failedAt: prev?.failedAt ?? null, inFlight: true });
  try {
    const [league, event] = key.split("/");
    const res = await fetch(`/api/games/${encodeURIComponent(league)}/${encodeURIComponent(event)}`, {
      signal,
      cache: "no-store",
      credentials: "same-origin",
    });
    if (!res.ok) throw new Error(String(res.status));
    const detail = (await res.json()) as GameDetail;
    cache.set(key, { detail, at: Date.now(), failedAt: null, inFlight: false });
    return true;
  } catch {
    const cur = cache.get(key);
    // Swiped away mid-fetch is not a failure: the next visit fetches at once.
    const failedAt = signal?.aborted ? (cur?.failedAt ?? null) : Date.now();
    cache.set(key, { detail: cur?.detail ?? null, at: cur?.at ?? 0, failedAt, inFlight: false });
    return false;
  }
}

/** Whether a one-off fetch is due: never fetched, or failed over a minute ago. */
function due(key: string, now: number) {
  const e = cache.get(key);
  if (!e) return true;
  if (e.inFlight || e.detail) return false;
  return e.failedAt == null || now - e.failedAt > RETRY_MS;
}

/**
 * `current`: the game card on screen (null when the card on screen is not a game). `nearby`: the game cards one swipe
 * away. Returns a lookup the deck hands each card.
 */
export function useGameDetail(current: GameItem | null, nearby: (GameItem | null)[]) {
  const [, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const currentKey = current ? keyOf(current) : null;
  const nearbyKeys = nearby
    .map((g) => (g && g.game.state !== "live" ? keyOf(g) : null))
    .filter((k): k is string => !!k)
    .join(",");

  // One fetch each for the cards a swipe away that are not live (a live one polls only once it is on screen).
  useEffect(() => {
    if (!nearbyKeys) return;
    const now = Date.now();
    for (const k of nearbyKeys.split(",")) {
      if (due(k, now)) void load(k).then((ok) => ok && mounted.current && bump());
    }
  }, [nearbyKeys, bump]);

  // The card on screen: live polls, anything else fetches once.
  const dbLive = current?.game.state === "live";
  const cachedState = currentKey ? cache.get(currentKey)?.detail?.state : undefined;
  const live = currentKey != null && cachedState !== "post" && (dbLive || cachedState === "in");

  useEffect(() => {
    if (!currentKey) return;
    const ctrl = new AbortController();
    const run = () => load(currentKey, ctrl.signal).then((ok) => ok && !ctrl.signal.aborted && bump());

    if (!live) {
      if (due(currentKey, Date.now())) void run();
      return () => ctrl.abort();
    }

    let timer: number | undefined;
    const start = () => {
      window.clearInterval(timer);
      const last = cache.get(currentKey)?.at ?? 0;
      if (Date.now() - last >= GAME_POLL_MS / 2) void run();
      timer = window.setInterval(() => void run(), GAME_POLL_MS);
    };
    const stop = () => {
      window.clearInterval(timer);
      timer = undefined;
    };
    const onVis = () => (document.visibilityState === "hidden" ? stop() : start());
    if (document.visibilityState !== "hidden") start();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVis);
      ctrl.abort();
    };
  }, [currentKey, live, bump]);

  return useCallback((item: GameItem): GameDetail | null => {
    const k = keyOf(item);
    return k ? (cache.get(k)?.detail ?? null) : null;
  }, []);
}
