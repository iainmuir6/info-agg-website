"use client";

// A /scroll quote card's hero chart: the last month's closes as an area, filled down from the line in the move's
// colour, with no axes. Hover (mouse or pen only, never touch, so a swipe that starts on it still moves the deck) shows
// the day and its price, as the Games card's win-probability chart does. Holds its size while the points load.
import { useId, useState } from "react";
import type { SparkPoint } from "@/lib/scroll/queries";
import { APP_TIME_ZONE } from "@/lib/format-date";
import { cn } from "@/lib/utils";

const W = 1000;
const H = 300;
/** Headroom above the high and below the low, as a share of the height, so the line never touches the edge. */
const PAD = 0.08;

const dayLabel = (t: string) =>
  new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: APP_TIME_ZONE });

export function PriceChart({
  points,
  format,
  className,
}: {
  points: SparkPoint[] | null;
  /** The price as the card prints it (formatQuotePrice). */
  format: (v: number) => string;
  className?: string;
}) {
  const id = useId().replace(/:/g, "");
  const [hover, setHover] = useState<number | null>(null);
  if (!points || points.length < 2) return <div aria-hidden className={className} />;

  const vals = points.map((p) => p.v);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const x = (i: number) => (i / (points.length - 1)) * W;
  const y = (v: number) => H * PAD + (1 - (v - min) / span) * H * (1 - 2 * PAD);
  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const area = `${line} L${W},${H} L0,${H} Z`;
  const up = vals[vals.length - 1] >= vals[0];
  const last = points[points.length - 1];
  const active = hover != null ? points[hover] : null;
  const frac = hover != null ? hover / (points.length - 1) : 1;
  const dot = active ?? last;

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") return;
    const r = e.currentTarget.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    setHover(Math.round(f * (points.length - 1)));
  };

  return (
    <div
      className={cn("relative", up ? "text-positive" : "text-negative", className)}
      onPointerMove={onMove}
      onPointerLeave={() => setHover(null)}
      role="img"
      aria-label={`${dayLabel(points[0].t)} ${format(points[0].v)} to ${dayLabel(last.t)} ${format(last.v)}`}
    >
      <svg aria-hidden viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
        <defs>
          <linearGradient id={`${id}-fill`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity={0.38} />
            <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
          </linearGradient>
        </defs>
        <path d={area} fill={`url(#${id}-fill)`} />
        <path d={line} fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        {hover != null && (
          <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} stroke="currentColor" strokeOpacity={0.5} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        )}
      </svg>
      <span
        aria-hidden
        className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current shadow-[0_0_0_4px_hsl(var(--background)),0_0_16px_currentColor]"
        style={{ left: `${(frac * 100).toFixed(2)}%`, top: `${((y(dot.v) / H) * 100).toFixed(2)}%` }}
      />
      {active && (
        <div
          className="pointer-events-none absolute top-0 z-10 rounded-xl border border-border bg-background/90 px-2.5 py-1.5 text-foreground shadow-lg backdrop-blur-md"
          style={{ left: `${(frac * 100).toFixed(2)}%`, transform: `translateX(${frac < 0.15 ? "0" : frac > 0.85 ? "-100%" : "-50%"})` }}
        >
          <p className="text-[10px] font-mono text-muted-foreground leading-none whitespace-nowrap">{dayLabel(active.t)}</p>
          <p className="mt-1 text-sm font-mono font-bold leading-none tabular-nums whitespace-nowrap">{format(active.v)}</p>
        </div>
      )}
    </div>
  );
}
