import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { rowsOf } from "@/lib/supabase/read";
import NewsInfiniteScroll from "./NewsInfiniteScroll";
import { formatDateTime } from "@/lib/format-date";
import { counted } from "@/lib/count";

export const metadata: Metadata = { title: "News" };

async function getNewsStats(supabase: Awaited<ReturnType<typeof createClient>>) {
  const [totalRes, nytRes, latestRes, filterRes] = await Promise.all([
    supabase.from("news_articles").select("*", { count: "exact", head: true }),
    supabase
      .from("news_articles")
      .select("*", { count: "exact", head: true })
      .eq("source", "nyt"),
    supabase
      .from("news_articles")
      .select("fetched_at")
      .order("fetched_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("news_articles").select("section, source").limit(1000),
  ]);
  rowsOf("news_articles", totalRes);
  rowsOf("news_articles", nytRes);

  // Filters are found in the data, so a section or source with no stories (or one the ETL no longer fetches) never
  // shows as a chip, but for a section the address asks for (NewsInfiniteScroll). A failed read is null: the list keeps the chips it had, and the stories still load.
  const options = (values: (string | null)[]) => ["All", ...new Set(values.filter((v) => v !== null && v !== "").map((v) => String(v).toLowerCase()).sort())];
  if (filterRes.error) console.error("news filters read failed:", filterRes.error.message);
  const rows = filterRes.error ? null : filterRes.data;
  return {
    chips: rows && { sections: options(rows.map((row) => row.section)), sources: options(rows.map((row) => row.source)) },
    total: totalRes.count ?? 0,
    nyt: nytRes.count ?? 0,
    lastSync: rowsOf("news_articles", latestRes)?.fetched_at ?? null,
  };
}

export default async function NewsPage() {
  const supabase = await createClient();
  const stats = await getNewsStats(supabase);

  const lastSyncStr = stats.lastSync ? formatDateTime(stats.lastSync, true) : "Never";

  return (
    <div className="px-3 sm:px-6 py-4 sm:py-6 space-y-6">
      {/* Page header */}
      <div>
        <div className="rule-double mb-3" />
        <div className="flex items-baseline justify-between">
          <h1
            className="text-2xl font-black tracking-tight"
            style={{ fontFamily: "Georgia, serif" }}
          >
            <span style={{ color: "hsl(220 90% 52%)" }}>◈</span> NEWS FEED
          </h1>
          <span className="text-xs font-mono text-muted-foreground">
            {counted(stats.total, "article")}
          </span>
        </div>

        {/* Stats row */}
        <div className="flex items-center gap-6 mt-2">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono tracking-wider text-muted-foreground uppercase">
              NYT
            </span>
            <span className="text-[10px] font-mono text-foreground font-bold">
              {stats.nyt.toLocaleString()}
            </span>
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <span className="text-[10px] font-mono tracking-wider text-muted-foreground uppercase">
              Last Sync
            </span>
            <span className="text-[10px] font-mono text-muted-foreground">{lastSyncStr}</span>
          </div>
        </div>
      </div>

      {/* Infinite scroll news list (client component) */}
      <NewsInfiniteScroll lastSync={stats.lastSync} chips={stats.chips} />
    </div>
  );
}
