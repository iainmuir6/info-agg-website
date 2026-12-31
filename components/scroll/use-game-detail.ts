"use client";

// Live ESPN detail for /scroll's Games cards (Iain, 2026-12-09). Data and polling only; the card draws it.
//  - The live game on screen polls GET /api/games/[league]/[event] every 15s, paused while the document is hidden
//    and stopped when the card leaves the screen or the game goes final.
//  - A final game is fetched once and kept for the session; an upcoming game is fetched once (no polling).
//  - The cards one swipe away get their one fetch ahead of time (never a poll), so a final card settles complete.
//  - Detail behind the stored game (an old cached copy of a game that has since started or ended) is never shown; a
//    finished game asks once more a moment later, when the server has refreshed its copy.
//  - A failed fetch leaves the card on its scoreboard view; a final or upcoming game retries after a minute.
import { useCallback, useEffect, useRef, useState } from "react";
import { detailBehind, type GameDetail } from "@/lib/espn-summary";
import type { GameItem } from "@/lib/scroll/types";

export const GAME_POLL_MS = 15_000;
const RETRY_MS = 60_000;
/** The server hands back its old copy while it refreshes; by now the new one is in. */
const STALE_MS = 1_500;

type Entry = { detail: GameDetail | null; at: number; failedAt: number | null; inFlight: boolean };

/** Detail by `league/event`, for the life of the tab. */
const cache = new Map<string, Entry>();

const keyOf = (item: GameItem) => (item.eventId ? `${item.game.leagueSlug}/${item.eventId}` : null);

async function load(key: string, stored: string, signal?: AbortSignal): Promise<boolean> {
  const prev = cache.get(key);
  if (prev?.inFlight) return false;
  cache.set(key, { detail: prev?.detail ?? null, at: prev?.at ?? 0, failedAt: prev?.failedAt ?? null, inFlight: true });
  try {
    const [league, event] = key.split("/");
    const ask = async () => {
      const res = await fetch(`/api/games/${encodeURIComponent(league)}/${encodeURIComponent(event)}`, {
        signal,
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()) as GameDetail;
    };
    let detail = await ask();
    if (stored === "final" && detailBehind(detail.state, stored)) {
      await new Promise((resolve) => setTimeout(resolve, STALE_MS));
      detail = await ask();
    }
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

/** Whether a one-off fetch is due: never fetched, or over a minute since it failed or came back behind the stored game. */
function due(key: string, stored: string, now: number) {
  const e = cache.get(key);
  if (!e) return true;
  if (e.inFlight) return false;
  if (e.detail) return detailBehind(e.detail.state, stored) && now - e.at > RETRY_MS;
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
    .map((g) => {
      const k = g && g.game.state !== "live" ? keyOf(g) : null;
      return k ? `${k}|${g!.game.state}` : null;
    })
    .filter((k): k is string => !!k)
    .join(",");

  // One fetch each for the cards a swipe away that are not live (a live one polls only once it is on screen).
  useEffect(() => {
    if (!nearbyKeys) return;
    const now = Date.now();
    for (const entry of nearbyKeys.split(",")) {
      const [k, stored] = entry.split("|");
      if (due(k, stored, now)) void load(k, stored).then((ok) => ok && mounted.current && bump());
    }
  }, [nearbyKeys, bump]);

  // The card on screen: live polls, anything else fetches once.
  const stored = current?.game.state ?? "";
  const dbLive = stored === "live";
  const cached = currentKey ? cache.get(currentKey)?.detail?.state : undefined;
  const cachedState = cached && !detailBehind(cached, stored) ? cached : undefined;
  const live = currentKey != null && cachedState !== "post" && (dbLive || cachedState === "in");

  useEffect(() => {
    if (!currentKey) return;
    const ctrl = new AbortController();
    const run = () => load(currentKey, stored, ctrl.signal).then((ok) => ok && !ctrl.signal.aborted && bump());

    if (!live) {
      if (due(currentKey, stored, Date.now())) void run();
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
  }, [currentKey, stored, live, bump]);

  return useCallback((item: GameItem): GameDetail | null => {
    const k = keyOf(item);
    const detail = k ? (cache.get(k)?.detail ?? null) : null;
    return detail && !detailBehind(detail.state, item.game.state) ? detail : null;
  }, []);
}
