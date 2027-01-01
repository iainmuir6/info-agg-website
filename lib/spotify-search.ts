import "server-only";

// Server-side Spotify show search (client-credentials flow) backing the
// "look up a podcast to favorite" UI. Read-only and user-triggered — not
// part of the ETL, so it isn't subject to the ETL's rate/perf constraints.

import type { Answer } from "@/lib/complete-only";
import { shapeEpisode, type PodcastEpisode } from "@/lib/scroll/episodes";

/** How long one Spotify request may take, so a stall becomes a failure the callers already handle. */
const REQUEST_MS = 5_000;
/** How long a failed or partial answer stands before Spotify is asked again. */
export const SPOTIFY_RETRY_MS = 2 * 60_000;

type CachedToken = { token: string; expiresAt: number };
let cachedToken: CachedToken | null = null;

async function getAccessToken(): Promise<string | null> {
  if (cachedToken && cachedToken.expiresAt > Date.now()) {
    return cachedToken.token;
  }

  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(REQUEST_MS),
  });
  if (!res.ok) return null;

  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) return null;

  // Refresh a little early so a search never races an about-to-expire token.
  cachedToken = { token: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 - 30_000 };
  return cachedToken.token;
}

export type PodcastSearchResult = {
  showId: string;
  name: string;
  publisher: string | null;
  imageUrl: string | null;
};

/** Search Spotify shows (podcasts) by name. Throws when the search itself
 *  fails, so the UI can tell that apart from "no results". */
export async function searchPodcasts(query: string, limit = 10): Promise<PodcastSearchResult[]> {
  const token = await getAccessToken();
  if (!token) throw new Error("spotify token unavailable");

  const params = new URLSearchParams({ q: query, type: "show", market: "US", limit: String(limit) });
  const res = await fetch(`https://api.spotify.com/v1/search?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(REQUEST_MS),
  });
  if (!res.ok) throw new Error(`spotify search ${res.status}`);

  const data = await res.json();
  const items = data?.shows?.items ?? [];
  return items.map((item: Record<string, unknown>) => ({
    showId: item.id,
    name: item.name,
    publisher: item.publisher ?? null,
    imageUrl: (item.images as { url?: string }[] | undefined)?.[0]?.url ?? null,
  }));
}


/** Cover art for a set of show IDs, keyed by ID.
 *
 *  The curated TOP_PODCASTS list carries only names and IDs, so the homepage
 *  card had a generic glyph where every other card shows artwork. Spotify's
 *  /v1/shows endpoint takes up to 50 IDs per request, so the whole list is one
 *  call — wrapped in unstable_cache by the caller so it is not re-fetched on
 *  every render. A failure leaves covers out and says the answer is not complete; callers fall back to the glyph.
 */
export async function getShowImages(
  showIds: string[],
  /** The smallest cover width worth decoding: 64 for the home card's ~24px thumb, more for a full card. */
  minWidth = 64,
): Promise<Answer<Record<string, string>>> {
  if (showIds.length === 0) return { value: {}, complete: true };

  const token = await getAccessToken().catch(() => null);
  if (!token) return { value: {}, complete: false };

  const out: Record<string, string> = {};
  let complete = true;
  // 50 is Spotify's hard cap on this endpoint.
  for (let i = 0; i < showIds.length; i += 50) {
    const batch = showIds.slice(i, i + 50);
    try {
      const res = await fetch(
        `https://api.spotify.com/v1/shows?ids=${batch.join(",")}&market=US`,
        { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(REQUEST_MS) }
      );
      if (!res.ok) {
        complete = false;
        continue;
      }
      const data = (await res.json()) as {
        shows?: ({ id?: string; images?: { url?: string; width?: number }[] } | null)[];
      };
      for (const show of data.shows ?? []) {
        if (!show?.id) continue;
        // Smallest image that is still >= the size the caller renders, so the
        // browser is not decoding a 640px cover for a thumbnail.
        const images = [...(show.images ?? [])].sort(
          (a, b) => (a.width ?? 0) - (b.width ?? 0)
        );
        const pick = images.find((im) => (im.width ?? 0) >= minWidth) ?? images[images.length - 1];
        if (pick?.url) out[show.id] = pick.url;
      }
    } catch {
      // Leave this batch out; the glyph fallback covers it.
      complete = false;
    }
  }
  return { value: out, complete };
}

/** Each show's latest episode, keyed by show ID (Iain, 2026-12-09: /scroll's podcast cards show it). Spotify has no
 *  batch endpoint for this, so it is one /v1/shows/{id}/episodes?limit=1 call per show, all in parallel. Failure-soft:
 *  a show whose call fails (or that has no episode) maps to null, and a failed call makes the answer incomplete. The
 *  caller caches it (lib/podcast-episodes.ts). */
export async function getLatestEpisodes(showIds: string[]): Promise<Answer<Record<string, PodcastEpisode | null>>> {
  const ids = [...new Set(showIds)].filter((id) => /^[A-Za-z0-9]+$/.test(id));
  if (ids.length === 0) return { value: {}, complete: true };
  const token = await getAccessToken().catch(() => null);
  if (!token) return { value: {}, complete: false };

  let complete = true;
  const entries = await Promise.all(
    ids.map(async (id): Promise<[string, PodcastEpisode | null]> => {
      try {
        const res = await fetch(`https://api.spotify.com/v1/shows/${id}/episodes?limit=1&market=US`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(REQUEST_MS),
        });
        if (!res.ok) {
          // A show Spotify does not have is an answer, not a failure.
          if (res.status !== 404) complete = false;
          return [id, null];
        }
        return [id, shapeEpisode(await res.json())];
      } catch {
        complete = false;
        return [id, null];
      }
    }),
  );
  return { value: Object.fromEntries(entries), complete };
}
