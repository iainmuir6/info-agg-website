import "server-only";
import { unstable_cache } from "next/cache";
import { completeOnly, orPartial } from "@/lib/complete-only";
import { getLatestEpisodes, SPOTIFY_RETRY_MS } from "@/lib/spotify-search";

// Each show's latest episode for /scroll's podcast cards (Iain, 2026-12-09). Spotify is not part of the ETL, so this is
// cached here, as the cover art is (lib/podcast-images.ts), for an hour: new episodes land within the hour, and the per-show
// calls run at most once an hour per list of shows (the ids are the cache key). Only a whole answer is cached
// (lib/complete-only.ts).
export const getPodcastEpisodes = orPartial(
  unstable_cache(completeOnly((ids: string[]) => getLatestEpisodes(ids), SPOTIFY_RETRY_MS), ["podcast-episodes"], {
    revalidate: 3600,
  }),
);
