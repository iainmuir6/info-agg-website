"use client";

// The pieces of ESPN game detail a /scroll Games card shows (data: lib/espn-summary.ts, polling:
// use-game-detail.ts): the linescore, the win-probability game flow, leaders and the team-stat comparison. Plain
// presentational parts; nothing here captures a pointer, so a swipe that starts on them still moves the deck.
import { useId, useState } from "react";
import { chartColors, type GameDetail, type GameDetailTeam, type Leader } from "@/lib/espn-summary";
import { cn } from "@/lib/utils";

const LABEL = "text-[10px] font-mono tracking-widest uppercase";
/** Extra rows only where the stage is tall enough to hold them (the card cannot scroll). */
const TALL_ONLY = "hidden [@media(min-height:820px)]:flex";

/** A team's name for the card: ESPN's short name on phones, the full one from sm up. */
export function TeamName({ team }: { team: Pick<GameDetailTeam, "name" | "short"> }) {
  return (
    <>
      <span className="sm:hidden">{team.short}</span>
      <span className="hidden sm:inline">{team.name}</span>
    </>
  );
}

/* ── Linescore ───────────────────────────────────────────────────────────── */

export function LineScore({ detail }: { detail: GameDetail }) {
  const cols = detail.periodLabels;
  if (cols.length === 0) return null;
  const baseball = detail.sport === "baseball";
  const rows: GameDetailTeam[] = [detail.away, detail.home];
  const cell = "px-0.5 py-1 text-center tabular-nums";
  return (
    <div className="w-full">
      <table className="w-full table-fixed text-[11px] sm:text-xs font-mono">
        <thead>
          <tr className="text-muted-foreground">
            <th className="w-12 sm:w-16 py-1 text-left font-normal">
              <span className="sr-only">Team</span>
            </th>
            {cols.map((c, i) => (
              <th key={i} className={cn(cell, "font-normal")}>
                {c}
              </th>
            ))}
            <th className={cn(cell, "font-bold text-foreground")}>{baseball ? "R" : "T"}</th>
            {baseball && <th className={cn(cell, "font-normal")}>H</th>}
            {baseball && <th className={cn(cell, "font-normal")}>E</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id || t.abbr} className="border-t border-border">
              <td className="py-1 text-left font-bold whitespace-nowrap">
                {t.abbr}
                {t.possession && (
                  <span aria-label="Possession" className="ml-1 text-sports">
                    ●
                  </span>
                )}
              </td>
              {cols.map((_, i) => (
                <td key={i} className={cell}>
                  {t.linescores[i] ?? ""}
                </td>
              ))}
              <td className={cn(cell, "font-bold")}>{t.score ?? "–"}</td>
              {baseball && <td className={cell}>{t.hits ?? "–"}</td>}
              {baseball && <td className={cell}>{t.errors ?? "–"}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {detail.situation && <p className={cn(LABEL, "mt-1 text-muted-foreground tabular-nums")}>{detail.situation}</p>}
    </div>
  );
}

/* ── Win probability ─────────────────────────────────────────────────────── */

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** The home side's win chance across the game: the line against the 50% mark, filled toward whoever leads in that
 *  team's colour. Hover (mouse or pen only, never touch) shows the play's period, clock, both chances and the score. */
export function WinProbabilityChart({ detail, className }: { detail: GameDetail; className?: string }) {
  const id = useId().replace(/:/g, "");
  const [hover, setHover] = useState<number | null>(null);
  const pts = detail.winProbability;
  if (pts.length < 2) return null;

  const W = 1000;
  const H = 100;
  const x = (i: number) => (i / (pts.length - 1)) * W;
  const y = (v: number) => (1 - v) * H;
  const line = pts.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.home).toFixed(2)}`).join(" ");
  const area = `${line} L${W},${H / 2} L0,${H / 2} Z`;
  const colors = chartColors(detail.away, detail.home);
  const homeColor = colors.home ?? "hsl(var(--sports-accent))";
  const awayColor = colors.away ?? "hsl(var(--muted-foreground))";
  // A line between periods, where ESPN says which period each play is in.
  const breaks = pts.flatMap((p, i) => (i > 0 && p.period && pts[i - 1].period && p.period !== pts[i - 1].period ? [i] : []));
  const last = pts[pts.length - 1];
  const active = hover != null ? pts[hover] : null;

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") return;
    const r = e.currentTarget.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    setHover(Math.round(frac * (pts.length - 1)));
  };
  const frac = hover != null ? hover / (pts.length - 1) : 0;

  return (
    <div className={cn("w-full", className)}>
      <div className="flex items-center justify-between">
        <span className={cn(LABEL, "text-muted-foreground")}>Win Probability</span>
      </div>
      <div
        className="relative mt-1 h-20 sm:h-28"
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        role="img"
        aria-label={`Win Probability: ${detail.home.abbr} ${pct(last.home)}, ${detail.away.abbr} ${pct(1 - last.home)}`}
      >
        <svg aria-hidden viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          <defs>
            <clipPath id={`${id}-top`}>
              <rect x="0" y="0" width={W} height={H / 2} />
            </clipPath>
            <clipPath id={`${id}-bottom`}>
              <rect x="0" y={H / 2} width={W} height={H / 2} />
            </clipPath>
          </defs>
          <path d={area} fill={homeColor} fillOpacity={0.35} clipPath={`url(#${id}-top)`} />
          <path d={area} fill={awayColor} fillOpacity={0.35} clipPath={`url(#${id}-bottom)`} />
          {breaks.map((i) => (
            <line key={i} x1={x(i)} x2={x(i)} y1={0} y2={H} stroke="currentColor" strokeOpacity={0.12} vectorEffect="non-scaling-stroke" />
          ))}
          <line x1={0} x2={W} y1={H / 2} y2={H / 2} stroke="currentColor" strokeOpacity={0.3} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
          <path d={line} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          {hover != null && (
            <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} stroke="currentColor" strokeOpacity={0.45} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
          )}
        </svg>
        {hover != null && (
          <span
            aria-hidden
            className="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground"
            style={{ left: `${(frac * 100).toFixed(2)}%`, top: `${((1 - pts[hover].home) * 100).toFixed(2)}%` }}
          />
        )}
        <span className={cn(LABEL, "pointer-events-none absolute left-1 top-0.5 font-bold tabular-nums")}>
          {detail.home.abbr} {pct(last.home)}
        </span>
        <span className={cn(LABEL, "pointer-events-none absolute left-1 bottom-0.5 font-bold tabular-nums")}>
          {detail.away.abbr} {pct(1 - last.home)}
        </span>
        {active && (
          <div
            className="pointer-events-none absolute top-1 z-10 border border-border bg-background px-2 py-1 shadow-sm"
            style={{
              left: `${(frac * 100).toFixed(2)}%`,
              transform: `translateX(${frac < 0.2 ? "0" : frac > 0.8 ? "-100%" : "-50%"})`,
            }}
          >
            {(active.period || active.clock) && (
              <p className="text-[9px] font-mono text-muted-foreground leading-none whitespace-nowrap tabular-nums">
                {[active.period, active.clock].filter(Boolean).join(" ")}
              </p>
            )}
            <p className="text-[11px] font-mono font-bold leading-tight tabular-nums whitespace-nowrap">
              {detail.away.abbr} {pct(1 - active.home)} · {detail.home.abbr} {pct(active.home)}
            </p>
            {active.awayScore != null && active.homeScore != null && (
              <p className="text-[11px] font-mono leading-tight tabular-nums whitespace-nowrap">
                {detail.away.abbr} {active.awayScore} – {active.homeScore} {detail.home.abbr}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Leaders and team stats ──────────────────────────────────────────────── */

function LeaderList({ abbr, leaders, align }: { abbr: string; leaders: Leader[]; align: "left" | "right" }) {
  return (
    <div className={cn("min-w-0 flex flex-col gap-1.5", align === "right" && "items-end text-right")}>
      <span className={cn(LABEL, "font-bold")}>{abbr}</span>
      {leaders.map((l, i) => (
        <div key={l.category} className={cn("min-w-0 max-w-full flex-col", i === 0 ? "flex" : TALL_ONLY, align === "right" && "items-end")}>
          <span className={cn(LABEL, "text-muted-foreground truncate max-w-full")}>{l.category}</span>
          <span className="text-sm leading-tight truncate max-w-full">
            {l.athlete} <span className="font-mono font-bold tabular-nums">{l.value}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

export function Leaders({ detail }: { detail: GameDetail }) {
  const { away, home } = detail.leaders;
  if (away.length === 0 && home.length === 0) return null;
  return (
    <div className="grid grid-cols-2 gap-4">
      <LeaderList abbr={detail.away.abbr} leaders={away} align="left" />
      <LeaderList abbr={detail.home.abbr} leaders={home} align="right" />
    </div>
  );
}

const SHOWN_STATS = 4;

export function TeamStats({ detail }: { detail: GameDetail }) {
  if (detail.stats.length === 0) return null;
  return (
    <div className="flex flex-col">
      {detail.stats.map((s, i) => (
        <div
          key={s.label}
          className={cn("grid grid-cols-[1fr_auto_1fr] items-baseline gap-3 py-0.5", i < SHOWN_STATS ? "grid" : "hidden [@media(min-height:900px)]:grid")}
        >
          <span className="text-sm font-mono tabular-nums">{s.away}</span>
          <span className={cn(LABEL, "text-muted-foreground text-center")}>{s.label}</span>
          <span className="text-sm font-mono tabular-nums text-right">{s.home}</span>
        </div>
      ))}
    </div>
  );
}
