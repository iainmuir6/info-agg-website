import { Bar, PageHeaderSkeleton } from "@/components/page-skeleton";

/** League page loading shell: standings, then scores. A team page has its own. */
export default function LeagueLoading() {
  return (
    <div className="px-3 sm:px-6 py-4 sm:py-6 space-y-6">
      <PageHeaderSkeleton />
      <section>
        <div className="mb-2"><Bar w="w-20" h="h-3.5" /></div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-px bg-border border border-border">
          {Array.from({ length: 2 }).map((_, col) => (
            <div key={col} className="bg-background">
              {Array.from({ length: 15 }).map((_, i) => (
                <div key={i} className="h-[29px] px-3 flex items-center gap-2 border-b border-border last:border-0">
                  <div className="w-4 h-4 bg-secondary animate-pulse shrink-0" />
                  <Bar w="w-28" />
                  <div className="ml-auto"><Bar w="w-24" /></div>
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>
      <section>
        <div className="mb-2"><Bar w="w-16" h="h-3.5" /></div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-px bg-border border border-border">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="bg-background px-2 py-2"><Bar w="w-full" h="h-4" /></div>
          ))}
        </div>
      </section>
    </div>
  );
}
