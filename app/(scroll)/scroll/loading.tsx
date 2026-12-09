import { Bar, Chrome, ScrollScreen, SkeletonCard } from "@/components/scroll/scroll-cards";

/** /scroll's loading shell: the deck's own floating top bar and one skeleton card. No text. */
export default function ScrollLoading() {
  return (
    <ScrollScreen>
      <Chrome
        back={<div className="scroll-glass size-11 rounded-full" />}
        counter={<Bar w="w-10" h="h-2.5" />}
        tabs={
          <div className="scroll-glass flex h-11 w-full items-center rounded-full px-1 sm:w-auto">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex flex-1 items-center justify-center px-2 sm:flex-none sm:px-4">
                <Bar w="w-12" h="h-2.5" />
              </div>
            ))}
          </div>
        }
      />
      <div className="absolute inset-0 overflow-hidden">
        <SkeletonCard />
      </div>
    </ScrollScreen>
  );
}
