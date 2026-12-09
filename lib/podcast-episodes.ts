import "server-only";
import { unstable_cache } from "next/cache";
import { getLatestEpisodes } from "@/lib/spotify-search";

// Each show's latest episode for /scroll's podcast cards (Iain, 2026-12-09). Spotify is not part of the ETL, so this is
// cached here, as the cover art is (lib/podcast-images.ts), for an hour: new episodes land within the hour, and the per-show
// calls run at most once an hour per list of shows (the ids are the cache key).
export const getPodcastEpisodes = unstable_cache(async (ids: string[]) => getLatestEpisodes(ids), ["podcast-episodes"], {
  revalidate: 3600,
});
