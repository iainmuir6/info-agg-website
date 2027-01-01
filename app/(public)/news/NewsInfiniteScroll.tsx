"use client";

import { useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { APP_TIME_ZONE } from "@/lib/format-date";
import { olderThanNullsLast } from "@/lib/scroll/keyset";
import { ThumbImage } from "@/components/thumb-image";
import { TAP_Y } from "@/components/tap-area";

type Article = {
  id: string;
  source: string;
  section: string | null;
  title: string;
  abstract: string | null;
  byline: string | null;
  url: string;
  image_url: string | null;
  published_at: string | null;
};

const PAGE_SIZE = 20;
/** Most stories read at once when coming back to a long list. */
const MAX_RESTORED = 200;
const ALL = "All";

/** How far the reader had got, kept on this page's own history entry: Back and a reload find it, a fresh visit does not. */
type Place = { count: number; y: number };
const readPlace = (): Place | null => (window.history.state?.newsPlace as Place | undefined) ?? null;
function savePlace(place: Place) {
  try {
    window.history.replaceState({ ...window.history.state, newsPlace: place }, "");
  } catch {
    // Safari refuses too many of these in a row; the next one is close enough.
  }
}

/** Puts a filter in the address without leaving the page (Next keeps useSearchParams in step). */
function setFilter(name: "section" | "source", value: string) {
  const params = new URLSearchParams(window.location.search);
  if (value === ALL) params.delete(name);
  else params.set(name, value);
  const query = params.toString();
  window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
}

/** `lastSync`: the newest stored story's time, so a page read again (components/refresh-on-return.tsx) reads the list again. */
export default function NewsInfiniteScroll({ lastSync }: { lastSync: string | null }) {
  // Filter options are discovered from the data — a section or source with no
  // stories (or one the ETL no longer fetches) never appears as a chip.
  const [sections, setSections] = useState<string[]>(["All"]);
  const [sources, setSources] = useState<string[]>(["All"]);
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [failed, setFailed] = useState(false);
  const filters = useSearchParams();
  const section = filters.get("section") ?? ALL;
  const source = filters.get("source") ?? ALL;

  const observerRef = useRef<IntersectionObserver | null>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const requestSeq = useRef(0);
  /** The latest read, so Try Again repeats the one that failed. */
  const asked = useRef<{ after: Article | null; keep?: number }>({ after: null });
  /** Where to scroll once the restored stories are drawn. */
  const restoreY = useRef<number | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const supabase = createClient();
        const { data } = await supabase
          .from("news_articles")
          .select("section, source")
          .limit(1000);
        const secs = new Set<string>();
        const srcs = new Set<string>();
        for (const row of data ?? []) {
          if (row.section) secs.add(String(row.section).toLowerCase());
          if (row.source) srcs.add(String(row.source).toLowerCase());
        }
        setSections(["All", ...[...secs].sort()]);
        setSources(["All", ...[...srcs].sort()]);
      } catch {
        // leave the defaults ("All" only) in place
      }
    })();
  }, []);

  const fetchArticles = useCallback(
    // `keep`: read the list again from the top, that many stories, with the old ones on screen until the new arrive.
    async (after: Article | null, keep?: number) => {
      // A newer request (a filter change above all) makes this one's answer stale.
      const seq = ++requestSeq.current;
      asked.current = { after, keep };
      setFailed(false);
      setLoading(!after && !keep);
      setLoadingMore(!!after);
      if (!after && !keep) setArticles([]);
      const place = after || keep ? null : readPlace();
      // A saved place is worth a short read; a list on screen comes back whole, up to what one request returns.
      const wanted = keep ?? Math.min(place?.count ?? 0, MAX_RESTORED);
      const limit = Math.min(Math.max(wanted, PAGE_SIZE), 1000);

      try {
        let query = createClient()
          .from("news_articles")
          .select("id, source, section, title, abstract, byline, url, image_url, published_at")
          .order("published_at", { ascending: false, nullsFirst: false })
          .order("id", { ascending: false })
          .limit(limit);

        if (section !== "All") query = query.eq("section", section);
        if (source !== "All") query = query.eq("source", source);
        if (after) query = query.or(olderThanNullsLast("published_at", { ts: after.published_at, id: after.id }));

        const { data, error } = await query;
        if (seq !== requestSeq.current) return;
        if (error) throw error;

        const incoming = (data ?? []) as Article[];
        if (place) restoreY.current = place.y;
        setArticles((prev) => (after ? [...prev, ...incoming] : incoming));
        setHasMore(incoming.length === limit);
      } catch (err) {
        if (seq !== requestSeq.current) return;
        console.error("Error fetching articles:", err);
        setFailed(true);
      } finally {
        if (seq === requestSeq.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [section, source]
  );

  // First load, and a fresh start on a filter change
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchArticles(null);
  }, [fetchArticles]);

  const syncShown = useRef(lastSync);
  useEffect(() => {
    if (syncShown.current === lastSync) return;
    syncShown.current = lastSync;
    fetchArticles(null, articles.length);
  }, [lastSync, fetchArticles, articles.length]);

  useLayoutEffect(() => {
    if (articles.length === 0 || loading || restoreY.current == null) return;
    window.scrollTo({ top: restoreY.current, behavior: "instant" });
    restoreY.current = null;
  }, [articles.length, loading]);

  // Remember the place once scrolling settles
  useEffect(() => {
    if (articles.length === 0) return;
    let timer: number | undefined;
    const settle = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => savePlace({ count: articles.length, y: window.scrollY }), 400);
    };
    settle();
    window.addEventListener("scroll", settle, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("scroll", settle);
    };
  }, [articles.length]);

  const last = articles[articles.length - 1] ?? null;

  // Intersection observer for infinite scroll sentinel
  useEffect(() => {
    if (observerRef.current) observerRef.current.disconnect();

    observerRef.current = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && last && hasMore && !failed && !loadingMore && !loading) {
          fetchArticles(last);
        }
      },
      { rootMargin: "200px" }
    );

    if (sentinelRef.current) {
      observerRef.current.observe(sentinelRef.current);
    }

    return () => observerRef.current?.disconnect();
  }, [last, hasMore, failed, loadingMore, loading, fetchArticles]);

  const formatDate = (dateStr: string | null) => {
    if (!dateStr) return "";
    try {
      return new Date(dateStr).toLocaleDateString("en-US", {
        timeZone: APP_TIME_ZONE,
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "";
    }
  };

  return (
    <div>
      {/* Filter bar */}
      <div className="flex flex-wrap gap-2 max-sm:gap-y-5 mb-6">
        <div className="flex items-center gap-1 max-sm:gap-x-2 max-sm:gap-y-5 flex-wrap">
          <span className="text-[10px] font-mono tracking-widest text-muted-foreground uppercase mr-1">
            Section
          </span>
          {sections.map((s) => (
            <button
              key={s}
              onClick={() => setFilter("section", s)}
              aria-pressed={section === s}
              className={`${TAP_Y} before:-inset-x-1 relative text-[10px] font-mono uppercase tracking-wider px-2 py-1 border transition-colors ${
                section === s
                  ? "border-news bg-news text-white"
                  : "border-border text-muted-foreground hover:border-foreground hover:text-foreground"
              }`}
              style={
                section === s
                  ? { borderColor: "hsl(220 90% 52%)", backgroundColor: "hsl(220 90% 52%)", color: "white" }
                  : {}
              }
            >
              {s}
            </button>
          ))}
        </div>
        <div className={`items-center gap-1 max-sm:gap-x-2 ${sources.length > 2 ? "flex" : "hidden"}`}>
          <span className="text-[10px] font-mono tracking-widest text-muted-foreground uppercase mr-1">
            Source
          </span>
          {sources.map((s) => (
            <button
              key={s}
              onClick={() => setFilter("source", s)}
              aria-pressed={source === s}
              className={`${TAP_Y} before:-inset-x-1 relative text-[10px] font-mono uppercase tracking-wider px-2 py-1 border transition-colors ${
                source === s
                  ? "border-foreground bg-foreground text-background"
                  : "border-border text-muted-foreground hover:border-foreground hover:text-foreground"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Article list */}
      {loading ? (
        <div className="space-y-px bg-border">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="bg-background p-4 animate-pulse">
              <div className="h-3 bg-secondary rounded w-1/4 mb-2" />
              <div className="h-4 bg-secondary rounded w-3/4 mb-1" />
              <div className="h-3 bg-secondary rounded w-full" />
            </div>
          ))}
        </div>
      ) : articles.length === 0 && !failed ? (
        <div className="border border-border p-12 text-center">
          <p className="text-xs font-mono text-muted-foreground tracking-wider">
            NO ARTICLES YET
          </p>
          <p className="text-xs font-mono text-muted-foreground/70 mt-3">
            The next scheduled sync should populate this page — check back shortly.
          </p>
        </div>
      ) : (
        <div className="space-y-px bg-border">
          {articles.map((article, i) => (
            <article
              key={article.id}
              className="bg-background group animate-fade-in-up"
              style={{ animationDelay: `${Math.min(i * 0.03, 0.3)}s` }}
            >
              <a
                href={article.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-stretch gap-0 hover:bg-secondary transition-colors"
              >
                {/* Article image */}
                <div className="w-24 h-20 shrink-0 overflow-hidden border-r border-border flex items-center justify-center">
                  <ThumbImage
                    src={article.image_url}
                    className="w-full h-full object-cover grayscale group-hover:grayscale-0 transition-all duration-300"
                    fallback={
                      <span className="text-[10px] font-mono text-muted-foreground/30 uppercase">
                        {article.source}
                      </span>
                    }
                  />
                </div>

                {/* Content */}
                <div className="flex-1 p-4 min-w-0 flex flex-col justify-center">
                  <div className="flex items-center gap-2 mb-1.5">
                    <span
                      className="text-[10px] font-mono uppercase tracking-widest"
                      style={{ color: "hsl(220 90% 52%)" }}
                    >
                      {article.source}
                    </span>
                    {article.section && (
                      <span className="text-[10px] font-mono text-muted-foreground uppercase">
                        · {article.section}
                      </span>
                    )}
                    <span className="text-[10px] font-mono text-muted-foreground ml-auto shrink-0">
                      {formatDate(article.published_at)}
                    </span>
                  </div>
                  <h2 className="text-sm font-bold leading-snug line-clamp-2 group-hover:underline">
                    {article.title}
                  </h2>
                  {article.abstract && (
                    <p className="text-xs text-muted-foreground mt-1 line-clamp-2 leading-relaxed">
                      {article.abstract}
                    </p>
                  )}
                  {article.byline && (
                    <p className="text-[10px] font-mono text-muted-foreground mt-1.5">
                      {article.byline}
                    </p>
                  )}
                </div>
              </a>
            </article>
          ))}
        </div>
      )}

      {/* Infinite scroll sentinel */}
      <div ref={sentinelRef} className="h-8" />

      {/* Loading more indicator */}
      {loadingMore && (
        <div className="py-6 flex items-center justify-center gap-3">
          <div className="w-1.5 h-1.5 bg-foreground animate-pulse-dot rounded-full" />
          <div className="w-1.5 h-1.5 bg-foreground animate-pulse-dot rounded-full stagger-2" />
          <div className="w-1.5 h-1.5 bg-foreground animate-pulse-dot rounded-full stagger-4" />
        </div>
      )}

      {failed && (
        <div className="py-6 flex flex-col items-center gap-3">
          <p className="text-xs font-mono text-muted-foreground tracking-wider">Couldn&apos;t Load Articles</p>
          <button
            onClick={() => fetchArticles(asked.current.after, asked.current.keep)}
            className={`${TAP_Y} before:inset-x-0 relative text-[10px] font-mono uppercase tracking-wider px-3 py-1.5 border border-border hover:border-foreground transition-colors`}
          >
            Try Again
          </button>
        </div>
      )}

      {!hasMore && !failed && articles.length > 0 && (
        <div className="py-6 text-center">
          <p className="text-[10px] font-mono text-muted-foreground tracking-widest uppercase">
            — End of Feed —
          </p>
        </div>
      )}
    </div>
  );
}
