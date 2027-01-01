import type { Metadata } from "next";
import { ThumbImage } from "@/components/thumb-image";
import { createClient } from "@/lib/supabase/server";
import { rowsOf } from "@/lib/supabase/read";
import {
  SPOTIFY_HOME_PLAYLISTS,
  SPOTIFY_EMBED_ALLOW,
  SPOTIFY_EMBED_CLASS,
  spotifyShowEmbedUrl,
  spotifyPlaylistEmbedUrl,
} from "@/lib/top-podcasts";
import { buildPodcastList } from "@/lib/podcast-list";
import { FavoritePodcastButton } from "@/components/favorite-podcast-button";
import { CollapsibleSection } from "@/components/collapsible-section";
import { formatDuration, formatViews, hoursAgo, VIDEO_FRESH_H } from "@/lib/media-format";
import { counted } from "@/lib/count";

export const metadata: Metadata = { title: "Media" };

type YouTubeVideo = {
  id: string;
  video_id: string;
  title: string;
  channel_title: string | null;
  thumbnail_url: string | null;
  published_at: string | null;
  view_count: number | null;
  like_count: number | null;
  duration: string | null;
};

async function getMediaData(supabase: Awaited<ReturnType<typeof createClient>>) {
  const res = await supabase
    .from("youtube_videos")
    .select("id, video_id, title, channel_title, thumbnail_url, published_at, view_count, like_count, duration")
    .gte("fetched_at", hoursAgo(VIDEO_FRESH_H))
    .order("view_count", { ascending: false })
    .limit(30);

  return { videos: (rowsOf("youtube_videos", res) ?? []) as YouTubeVideo[] };
}

export default async function MediaPage() {
  const supabase = await createClient();
  const { videos } = await getMediaData(supabase);

  const { data: claimsData } = await supabase.auth.getClaims();
  const signedIn = !!claimsData?.claims;
  const userId = claimsData?.claims?.sub as string | undefined;
  const favoriteRows = signedIn
    ? rowsOf(
        "watchlist_podcasts",
        await supabase.from("watchlist_podcasts").select("show_id, name, image_url").eq("user_id", userId!),
      )
    : null;
  const podcasts = buildPodcastList(favoriteRows ?? []);

  const hasYouTube = videos.length > 0;
  const hasData = hasYouTube || SPOTIFY_HOME_PLAYLISTS.length > 0 || podcasts.length > 0;

  return (
    <div className="px-3 sm:px-6 py-4 sm:py-6 space-y-8">
      {/* Page header */}
      <div>
        <div className="rule-double mb-3" />
        <div className="flex items-baseline justify-between">
          <h1
            className="text-2xl font-black tracking-tight"
            style={{ fontFamily: "Georgia, serif" }}
          >
            <span style={{ color: "hsl(340 78% 50%)" }}>◎</span> MEDIA
          </h1>
          <span className="text-xs font-mono text-muted-foreground">
            {counted(videos.length, "video")}
          </span>
        </div>
        <p className="text-xs font-mono text-muted-foreground mt-1 tracking-wider">
          SPOTIFY · PODCASTS · YOUTUBE
        </p>
      </div>

      {!hasData ? (
        <div className="border border-border p-12 text-center">
          <p className="text-xs font-mono text-muted-foreground tracking-wider">
            NO MEDIA DATA YET
          </p>
          <p className="text-xs font-mono text-muted-foreground/70 mt-3">
            The next scheduled sync should populate this page — check back shortly.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-px bg-border">
          {/* YouTube Trending — a card grid rather than a stacked list: at 30
              videos a single column ran far past the fold, and thumbnails are
              the point of a video feed. */}
          {hasYouTube && (
            <CollapsibleSection
              title="▶ YouTube — Trending"
              accent="hsl(0 72% 50%)"
              meta={counted(videos.length, "video")}
            >
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {videos.map((v) => {
                  const views = formatViews(v.view_count);
                  const dur = formatDuration(v.duration);
                  return (
                    <a
                      key={v.id}
                      href={`https://www.youtube.com/watch?v=${v.video_id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group flex flex-col border border-border hover:border-foreground transition-colors"
                    >
                      {/* The frame is unconditional so a dead or missing
                          thumbnail leaves an even card grid rather than a
                          short card with no image well. */}
                      <div className="relative aspect-video w-full overflow-hidden bg-secondary">
                        <ThumbImage
                          src={v.thumbnail_url}
                          detectYouTubePlaceholder
                          className="w-full h-full object-cover"
                          fallback={
                            <span
                              className="absolute inset-0 flex items-center justify-center text-lg"
                              style={{ color: "hsl(0 72% 50%)" }}
                            >
                              ▶
                            </span>
                          }
                        />
                        {dur && (
                          <span className="absolute bottom-1 right-1 bg-black/80 text-white text-[9px] font-mono px-1 py-0.5 leading-none rounded-sm">
                            {dur}
                          </span>
                        )}
                      </div>
                      <div className="p-2.5 flex-1">
                        <p className="text-xs font-semibold leading-snug line-clamp-2 group-hover:underline">
                          {v.title}
                        </p>
                        <p className="text-[10px] font-mono text-muted-foreground mt-1.5 truncate">
                          {v.channel_title}
                          {views && <span> · {views} {views === "1" ? "view" : "views"}</span>}
                        </p>
                      </div>
                    </a>
                  );
                })}
              </div>
            </CollapsibleSection>
          )}

          {/* Top Podcasts — curated, live show embeds. Full-width + a
              multi-column grid packs far more shows into the same vertical
              space than a single stacked column would. */}
          <CollapsibleSection
            title="🎙 Top Podcasts"
            accent="hsl(142 65% 42%)"
            meta={counted(podcasts.length, "show")}
          >
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {podcasts.map((p) => (
                <div key={p.showId} className="relative">
                  {signedIn && (
                    <FavoritePodcastButton
                      showId={p.showId}
                      name={p.name}
                      imageUrl={p.imageUrl}
                      initialFavorited={p.favorited}
                      signedIn={signedIn}
                      className="absolute top-1.5 right-1.5 z-10 bg-background/90 rounded-full w-5 h-5 flex items-center justify-center shadow"
                    />
                  )}
                  <iframe
                    src={spotifyShowEmbedUrl(p.showId)}
                    width="100%"
                    height="152"
                    allow={SPOTIFY_EMBED_ALLOW}
                    loading="lazy"
                    className={SPOTIFY_EMBED_CLASS}
                    title={`Spotify podcast: ${p.name}`}
                  />
                </div>
              ))}
            </div>
          </CollapsibleSection>

          {/* Spotify playlists last and collapsed: two 352px-tall embeds are
              the heaviest, least-scanned block on the page. Collapsed also
              means their iframes are never mounted until asked for. */}
          <CollapsibleSection
            title="♫ Spotify — Playlists"
            accent="hsl(340 78% 50%)"
            meta={counted(SPOTIFY_HOME_PLAYLISTS.length, "playlist")}
            defaultOpen={false}
          >
            <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
              {SPOTIFY_HOME_PLAYLISTS.map((p) => (
                <div key={p.playlistId}>
                  <p className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider mb-1.5">
                    {p.name}
                  </p>
                  <iframe
                    src={spotifyPlaylistEmbedUrl(p.playlistId)}
                    width="100%"
                    height="352"
                    allow={SPOTIFY_EMBED_ALLOW}
                    loading="lazy"
                    className={SPOTIFY_EMBED_CLASS}
                    title={`Spotify playlist: ${p.name}`}
                  />
                </div>
              ))}
            </div>
          </CollapsibleSection>
        </div>
      )}
    </div>
  );
}
