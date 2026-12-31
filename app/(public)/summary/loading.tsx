import { Bar, PageHeaderSkeleton } from "@/components/page-skeleton";

/** Briefing loading shell: the day and the week side by side. */
export default function SummaryLoading() {
  return (
    <div className="px-3 sm:px-6 py-4 sm:py-6 space-y-8">
      <PageHeaderSkeleton />
      <div className="grid gap-6 lg:grid-cols-2 items-start">
        {Array.from({ length: 2 }).map((_, col) => (
          <section key={col} className="border border-border bg-card">
            <div className="flex items-baseline justify-between gap-2 px-3 py-2 border-b border-border">
              <Bar w="w-32" h="h-3.5" />
              <Bar w="w-24" h="h-2.5" />
            </div>
            <div className="px-3 py-3 space-y-5">
              <Bar w="w-4/5" h="h-5" />
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="space-y-2">
                  <Bar w="w-24" h="h-2.5" />
                  <Bar w="w-full" />
                  <Bar w="w-full" />
                  <Bar w="w-2/3" />
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
