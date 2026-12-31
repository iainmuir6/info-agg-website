import { Bar, PageHeaderSkeleton } from "@/components/page-skeleton";

/** Almanac loading shell: the card grid, weather first. */
export default function MiscLoading() {
  return (
    <div className="px-3 sm:px-6 py-4 sm:py-6 space-y-8">
      <PageHeaderSkeleton />
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-px bg-border border border-border">
        {Array.from({ length: 12 }).map((_, i) => (
          <div key={i} className="bg-background p-4 space-y-3">
            <Bar w="w-24" h="h-2.5" />
            <Bar w="w-32" h="h-8" />
            {Array.from({ length: 4 }).map((_, j) => (
              <Bar key={j} w="w-full" h="h-2.5" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
