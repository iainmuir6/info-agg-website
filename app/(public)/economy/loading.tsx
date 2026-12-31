import { Bar, PageHeaderSkeleton } from "@/components/page-skeleton";

/** Economy loading shell: yield curve, spread history, then the macro charts. */
function ChartPanel({ height, children }: { height: string; children?: React.ReactNode }) {
  return (
    <div className="border border-border">
      <div className="px-4 py-2 border-b border-border"><Bar w="w-40" h="h-3.5" /></div>
      <div className="p-4"><div className={`${height} bg-secondary/60 rounded animate-pulse`} /></div>
      {children}
    </div>
  );
}

export default function EconomyLoading() {
  return (
    <div className="px-3 sm:px-6 py-4 sm:py-6 space-y-8">
      <PageHeaderSkeleton />
      <ChartPanel height="h-[220px]">
        <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-11 border-t border-border">
          {Array.from({ length: 11 }).map((_, i) => (
            <div key={i} className="px-2 py-2 border-r border-b border-border flex flex-col items-center gap-1">
              <Bar w="w-5" h="h-2" />
              <Bar w="w-10" h="h-4" />
            </div>
          ))}
        </div>
      </ChartPanel>
      <ChartPanel height="h-[180px]" />
      <div>
        <div className="mb-3"><Bar w="w-32" h="h-3.5" /></div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-px bg-border border border-border">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="bg-background p-4 space-y-2">
              <Bar w="w-28" h="h-3" />
              <Bar w="w-20" h="h-6" />
              <div className="h-[140px] bg-secondary/60 rounded animate-pulse" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
