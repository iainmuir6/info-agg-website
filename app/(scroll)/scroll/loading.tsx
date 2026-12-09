import { Bar, ScrollScreen, SkeletonCard } from "@/components/scroll/scroll-cards";

/** /scroll's loading shell: the deck's own frame, top bar and one skeleton card. No text. */
export default function ScrollLoading() {
  return (
    <ScrollScreen>
      <div className="shrink-0 border-b border-border">
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-border">
          <div className="size-11 rounded-full bg-secondary animate-pulse" />
          <Bar w="w-12" h="h-2.5" />
        </div>
        <div className="px-2 sm:px-6 flex items-center">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex-1 sm:flex-none flex items-center justify-center min-h-11 px-2 sm:px-4">
              <Bar w="w-12" h="h-2.5" />
            </div>
          ))}
        </div>
      </div>
      <div className="relative flex-1 min-h-0 overflow-hidden">
        <SkeletonCard />
      </div>
    </ScrollScreen>
  );
}
