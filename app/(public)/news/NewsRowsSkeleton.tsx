/** Rows shaped like a story's (NewsInfiniteScroll), for the route's loading shell and the list's own. */
export default function NewsRowsSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="space-y-px bg-border">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="bg-background flex items-stretch animate-pulse">
          <div className="w-24 h-20 shrink-0 border-r border-border bg-secondary" />
          <div className="flex-1 p-4 min-w-0 flex flex-col justify-center">
            <div className="flex items-center justify-between h-[15px] mb-1.5">
              <div className="h-2.5 w-28 bg-secondary rounded" />
              <div className="h-2.5 w-12 bg-secondary rounded" />
            </div>
            {/* A title, an abstract and a byline; on a phone the first two take two lines. */}
            {["h-[19px] w-full sm:w-3/4", "h-[19px] w-1/2 sm:hidden", "h-[19.5px] mt-1 w-full", "h-[19.5px] w-2/3 sm:hidden", "h-[15px] mt-1.5 w-24"].map((line) => (
              <div key={line} className={`py-1 ${line}`}>
                <div className="h-full bg-secondary rounded" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
