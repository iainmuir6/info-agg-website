import "server-only";
import { unstable_cache } from "next/cache";
import { getShowImages } from "@/lib/spotify-search";

// Podcast cover art. Spotify is not part of the ETL, so this is cached here rather than stored: one call covers the
// whole list, and the artwork changes far less often than the daily cache window. Home and /scroll share this wrapper;
// the arguments are part of the cache key, so /scroll's larger covers (minWidth 300) cache beside home's 64px ones.
export const getPodcastImages = unstable_cache(
  async (ids: string[], minWidth: number = 64) => getShowImages(ids, minWidth),
  ["podcast-images"],
  { revalidate: 86400 },
);
