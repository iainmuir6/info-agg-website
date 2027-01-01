import "server-only";
import { unstable_cache } from "next/cache";
import { completeOnly, orPartial } from "@/lib/complete-only";
import { getShowImages, SPOTIFY_RETRY_MS } from "@/lib/spotify-search";

// Podcast cover art. Spotify is not part of the ETL, so this is cached here rather than stored: one call covers the
// whole list, and the artwork changes far less often than the daily cache window. Home and /scroll share this wrapper;
// the arguments are part of the cache key, so /scroll's larger covers (minWidth 300) cache beside home's 64px ones.
// Only a whole answer is cached (lib/complete-only.ts).
export const getPodcastImages = orPartial(
  unstable_cache(
    completeOnly((ids: string[], minWidth: number = 64) => getShowImages(ids, minWidth), SPOTIFY_RETRY_MS),
    ["podcast-images"],
    { revalidate: 86400 },
  ),
);
