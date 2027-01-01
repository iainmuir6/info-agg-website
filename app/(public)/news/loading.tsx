import NewsRowsSkeleton from "./NewsRowsSkeleton";

/** News loading shell — mirrors the real page structure. */
function Bar({ w = "w-24", h = "h-3" }: { w?: string; h?: string }) {
  return <div className={`${h} ${w} bg-secondary rounded animate-pulse`} />;
}

function PageHeader() {
  return (
    <div>
      <div className="rule-double mb-3" />
      <div className="flex items-baseline justify-between">
        <Bar w="w-40" h="h-6" />
        <Bar w="w-28" h="h-3" />
      </div>
      <div className="mt-2"><Bar w="w-56" h="h-2.5" /></div>
    </div>
  );
}

export default function NewsLoading() {
  return (
    <div className="px-3 sm:px-6 py-4 sm:py-6 space-y-6">
      <PageHeader />
      {/* Filter chips */}
      <div className="flex flex-wrap gap-2 max-sm:gap-y-5">
        {Array.from({ length: 16 }).map((_, i) => (
          <Bar key={i} w="w-16" h="h-[25px]" />
        ))}
      </div>
      <NewsRowsSkeleton />
    </div>
  );
}
