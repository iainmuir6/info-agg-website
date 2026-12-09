"use client";

/** A bare price line for a /scroll quote card: no axes, no tooltip, coloured by first point against last. Holds its
 *  height while the points load, so the card never shifts. */
export function Sparkline({ points, className = "" }: { points: number[] | null; className?: string }) {
  const W = 300;
  const H = 64;
  if (!points || points.length < 2) return <div aria-hidden className={`h-16 ${className}`} />;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const d = points
    .map((p, i) => `${((i / (points.length - 1)) * W).toFixed(1)},${(H - 2 - ((p - min) / span) * (H - 4)).toFixed(1)}`)
    .join(" ");
  const up = points[points.length - 1] >= points[0];
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className={`h-16 w-full ${up ? "text-positive" : "text-negative"} ${className}`}
    >
      <polyline points={d} fill="none" stroke="currentColor" strokeWidth={1.75} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
