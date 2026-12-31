import { Bar, PageHeaderSkeleton } from "@/components/page-skeleton";

/** Media loading shell: the video card grid, then the podcast embeds. */
const GRID = "p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4";

function SectionBar() {
  return (
    <div className="flex items-center gap-3 px-5 py-3 border-b border-border border-l-[3px]">
      <Bar w="w-40" h="h-4" />
    </div>
  );
}

export default function MediaLoading() {
  return (
    <div className="px-3 sm:px-6 py-4 sm:py-6 space-y-8">
      <PageHeaderSkeleton />
      <div className="grid grid-cols-1 gap-px bg-border">
        <section className="bg-background">
          <SectionBar />
          <div className={GRID}>
            {Array.from({ length: 12 }).map((_, i) => (
              <div key={i} className="flex flex-col border border-border">
                <div className="aspect-video w-full bg-secondary animate-pulse" />
                <div className="p-2.5 space-y-1.5">
                  <Bar w="w-full" />
                  <Bar w="w-2/3" />
                  <Bar w="w-1/2" h="h-2.5" />
                </div>
              </div>
            ))}
          </div>
        </section>
        <section className="bg-background">
          <SectionBar />
          <div className={GRID}>
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-[152px] bg-secondary rounded-xl animate-pulse" />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
