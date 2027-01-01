import "server-only";
import { unstable_cache } from "next/cache";
import { completeOnly, orPartial } from "@/lib/complete-only";
import type { PodcastEpisode } from "@/lib/scroll/episodes";
import { getLatestEpisode, SPOTIFY_RETRY_MS } from "@/lib/spotify-search";

// Each show's latest episode for /scroll's podcast cards (Iain, 2026-12-09). Spotify is not part of the ETL, so this is
// cached here, as the cover art is (lib/podcast-images.ts), for an hour: new episodes land within the hour. Each show has
// its own entry, so one whose call fails holds back no other, and keeps its last good answer (lib/complete-only.ts).
const latestEpisode = orPartial(
  unstable_cache(completeOnly(getLatestEpisode, SPOTIFY_RETRY_MS), ["podcast-episode"], { revalidate: 3600 }),
);

/** The latest episodes, keyed by show ID. */
export async function getPodcastEpisodes(showIds: string[]): Promise<Record<string, PodcastEpisode | null>> {
  const ids = [...new Set(showIds)].filter((id) => /^[A-Za-z0-9]+$/.test(id));
  return Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await latestEpisode(id)] as const)));
}
