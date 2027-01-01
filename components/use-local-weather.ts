"use client";

// The "My Location" weather card's data (Iain, 2026-12-09), shared by /scroll's Almanac and /misc.
//  - Location: the browser's Geolocation API, asked once per device (coarse, a reading up to 30 min old is fine). The
//    answer is kept in localStorage: rounded coordinates, so later visits never prompt, or a denial, so a reader who
//    said no (or has no location) is never asked again and sees the pages exactly as before. A later revoke in the
//    browser's settings turns into a stored denial on the next visit. Inside Assistant a refusal is never stored and a
//    stored place is still used.
//  - Data: Open-Meteo and BigDataCloud straight from the browser. The coordinates go to those two only, never to our
//    server and never into one of our URLs. A reading is reused for 15 minutes (memory, then sessionStorage).
// Mapping and parsing are pure in lib/weather-local.ts.
import { useEffect, useState } from "react";
import {
  coordKey,
  mapOpenMeteo,
  openMeteoUrl,
  parseCached,
  parseGeo,
  placeLabel,
  reverseGeocodeUrl,
  serializeGeo,
  LOCAL_LABEL,
  type CachedLocalWeather,
  type Coords,
  type LocalWeather,
} from "@/lib/weather-local";

const GEO_KEY = "info-agg:geo:v1";
const CACHE_KEY = "info-agg:weather-local:v1";
const FETCH_TIMEOUT_MS = 8000;

const store = {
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

let memo: CachedLocalWeather | null = null;
let inflight: Promise<LocalWeather | null> | null = null;

/** A fresh reading for the stored coordinates, read synchronously (the /scroll deck places it at mount, so Back to a
 *  saved My Location card finds it). Null when there is none, the reader declined, or it is older than 15 minutes. */
export function readCachedLocalWeather(now = Date.now()): LocalWeather | null {
  if (typeof window === "undefined") return null;
  const geo = parseGeo(store.get("local", GEO_KEY));
  if (!geo || geo === "denied") return null;
  const key = coordKey(geo);
  if (memo) {
    const hit = parseCached(JSON.stringify(memo), key, now);
    if (hit) return hit;
  }
  return parseCached(store.get("session", CACHE_KEY), key, now);
}

/** Assistant's frame has no geolocation, so a refusal there is the frame's and not the reader's answer, and storage is
 *  shared with the site opened on its own. */
const inAssistant = () => document.documentElement.hasAttribute("data-in-assistant");

function remember(g: Coords | "denied") {
  if (g === "denied" && inAssistant()) return;
  store.set("local", GEO_KEY, serializeGeo(g));
}

function position(): Promise<Coords | "denied" | null> {
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      // Denied or no position: never ask again. A timeout may be passing, so it is not remembered.
      (e) => resolve(e.code === e.PERMISSION_DENIED || e.code === e.POSITION_UNAVAILABLE ? "denied" : null),
      { enableHighAccuracy: false, maximumAge: 30 * 60_000, timeout: 20_000 },
    );
  });
}

async function permission(): Promise<PermissionState | null> {
  try {
    return (await navigator.permissions?.query({ name: "geolocation" }))?.state ?? null;
  } catch {
    return null;
  }
}

/** Coordinates to use: stored ones (refreshed quietly when permission is already granted), else the one prompt. */
async function coords(): Promise<Coords | null> {
  const stored = parseGeo(store.get("local", GEO_KEY));
  if (stored === "denied") return null;
  if (!("geolocation" in navigator)) {
    remember("denied");
    return null;
  }
  if (stored) {
    const state = await permission();
    if (state === "denied" && !inAssistant()) {
      remember("denied");
      return null;
    }
    if (state === "granted") {
      // No prompt when already granted: keep the stored place current for the next visit.
      void position().then((p) => p && p !== "denied" && remember(p));
    }
    return stored;
  }
  const p = await position();
  if (!p) return null;
  remember(p);
  const saved = parseGeo(serializeGeo(p));
  return saved === "denied" ? null : saved;
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), credentials: "omit", referrerPolicy: "no-referrer" });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

async function load(): Promise<LocalWeather | null> {
  const c = await coords();
  if (!c) return null;
  const cached = readCachedLocalWeather();
  if (cached) return cached;
  const [forecast, place] = await Promise.all([
    getJson(openMeteoUrl(c)),
    getJson(reverseGeocodeUrl(c)).then(placeLabel, () => null),
  ]);
  const data = mapOpenMeteo(forecast, place);
  if (!data) return null;
  const value: LocalWeather = { city: place ?? LOCAL_LABEL, data, fetchedAt: new Date().toISOString() };
  memo = { key: coordKey(c), at: Date.now(), value };
  store.set("session", CACHE_KEY, JSON.stringify(memo));
  return value;
}

/** One load at a time per tab (Strict Mode runs effects twice; the prompt must still appear once). Failure-soft. */
export function resolveLocalWeather(): Promise<LocalWeather | null> {
  inflight ??= load()
    .catch((e) => {
      console.warn("[weather] my location failed:", e);
      return null;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/** The reader's own weather, or null until it arrives (and for good when declined or unavailable). `enabled` false never
 *  asks for or reads a location: /scroll signed out (Iain, 2026-12-28). */
export function useLocalWeather(enabled = true): LocalWeather | null {
  const [value, setValue] = useState<LocalWeather | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void resolveLocalWeather().then((v) => {
      if (alive && v) setValue(v);
    });
    return () => {
      alive = false;
    };
  }, [enabled]);
  return value;
}
