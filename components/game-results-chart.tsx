"use client";

import { useEffect, useRef, useState } from "react";
import { APP_TIME_ZONE } from "@/lib/format-date";
import { GOLD_TEXT, UP_TEXT } from "@/lib/contrast";
import { counted } from "@/lib/count";

export type GameResultBar = {
  id: string;
  /** ISO timestamp of the game */
  date: string | null;
  isHome: boolean;
  own: number;
  opp: number;
  oppAbbrev: string;
  /** Box score link (ESPN gamecast); null when we have no event id */
  url: string | null;
};

const WIN = "hsl(142 65% 42%)";
const LOSS = "hsl(0 72% 50%)";
const TIE = "hsl(var(--muted-foreground))";

/** Pixels of bar area above and below the zero line. Wins get more room
 *  because blowout wins and blowout losses are equally likely but the eye
 *  reads the upper half first. */
const UP_H = 58;
const DOWN_H = 44;

function easternParts(iso: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  // en-CA → "2026-07-29", sortable and unambiguous
  const key = d.toLocaleDateString("en-CA", { timeZone: APP_TIME_ZONE });
  return {
    monthKey: key.slice(0, 7),
    monthLabel: d.toLocaleDateString("en-US", { month: "short", timeZone: APP_TIME_ZONE }),
    dayLabel: d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: APP_TIME_ZONE }),
  };
}

/**
 * Season margin-of-victory strip: one bar per completed game, oldest on the
 * left. Green above the zero line is a win, red below is a loss, and bar height
 * is the margin. Bars are grouped into months, each month underscored.
 *
 * Wins and losses share ONE pixels-per-run scale rather than each filling its
 * own half. Scaling the halves independently would make a 3-run win and a
 * 12-run loss draw the same length, which is exactly the comparison the chart
 * exists to support.
 */
export function GameResultsChart({ games }: { games: GameResultBar[] }) {
  const [hover, setHover] = useState<number | null>(null);
  /** By finger the first tap shows a game and the next, on its bar, opens it: a bar is thinner than a fingertip. Where a
   *  finger can be used, a touch laptop too, the readout opens it as well, in its own row above the bars, on the newest game until one is tapped. */
  const firstTap = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);
  /** Which ends of the strip have more to scroll to; that end fades. */
  const [more, setMore] = useState({ left: false, right: false });

  // A long season is wider than a phone: it scrolls inside the card, opening on the newest game.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => {
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
    };
    el.scrollLeft = el.scrollWidth;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [games.length]);

  if (games.length === 0) return null;

  const margins = games.map((g) => g.own - g.opp);
  const maxWin = Math.max(0, ...margins);
  const maxLoss = Math.max(0, ...margins.map((m) => -m));
  // One scale for both directions; fall back so a team with only wins (or only
  // losses) still fills its half instead of dividing by zero.
  const scale = Math.min(
    maxWin > 0 ? UP_H / maxWin : Infinity,
    maxLoss > 0 ? DOWN_H / maxLoss : Infinity,
  );
  const px = (margin: number) =>
    Math.max(2, Math.round(Math.abs(margin) * (Number.isFinite(scale) ? scale : 1)));

  // Group into months, preserving chronological order
  const groups: { monthKey: string; monthLabel: string; items: { g: GameResultBar; i: number }[] }[] = [];
  games.forEach((g, i) => {
    const parts = easternParts(g.date);
    const monthKey = parts?.monthKey ?? "unknown";
    const monthLabel = parts?.monthLabel ?? "—";
    const last = groups[groups.length - 1];
    if (last && last.monthKey === monthKey) last.items.push({ g, i });
    else groups.push({ monthKey, monthLabel, items: [{ g, i }] });
  });

  // A refresh can bring a shorter list, a new season's, while a bar is still picked.
  const picked = hover != null && hover < games.length ? hover : null;
  const shown = picked ?? games.length - 1;
  const active = games[shown];
  const Readout = active.url ? "a" : "div";
  const activeMargin = active.own - active.opp;
  const activeParts = easternParts(active.date);
  // Clamped so the readout can't overhang either end of the strip.
  const activeLeft = ((shown + 0.5) / games.length) * 100;

  const record = margins.reduce(
    (acc, m) => (m > 0 ? { ...acc, w: acc.w + 1 } : m < 0 ? { ...acc, l: acc.l + 1 } : { ...acc, t: acc.t + 1 }),
    { w: 0, l: 0, t: 0 },
  );

  return (
    <section>
      <div className="flex items-baseline gap-2 flex-wrap mb-2">
        <p className="text-[10px] font-mono tracking-widest uppercase font-bold" style={{ color: GOLD_TEXT }}>
          Game Results
        </p>
        <p className="text-[9px] font-mono text-muted-foreground">
          Bar height is margin of victory
          <span className="[@media(hover:none)]:hidden"> · hover for detail · click for box score</span> · grouped by month
        </p>
        <p className="text-[9px] font-mono text-muted-foreground ml-auto tabular-nums">
          {counted(games.length, "game")} · {record.w}–{record.l}
          {record.t > 0 ? `–${record.t}` : ""}
        </p>
      </div>

      <div className="border border-border bg-background">
        <div
          ref={scroller}
          className="overflow-x-auto px-2 pt-2 pb-1 [&::-webkit-scrollbar]:hidden"
          style={
            more.left || more.right
              ? {
                  maskImage: `linear-gradient(to right, ${more.left ? "transparent" : "#000"}, #000 1.5rem calc(100% - 1.5rem), ${more.right ? "transparent" : "#000"})`,
                }
              : undefined
          }
        >
        <div
          className="relative min-w-max [@media(any-pointer:coarse)]:pt-12"
          onMouseLeave={() => setHover(null)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setHover(null);
          }}
        >
          {/* Readout for the hovered or tapped bar; over the bars it takes no pointer. */}
          <Readout
              // The bars are the links for a keyboard and a screen reader.
              {...(active.url ? { href: active.url, target: "_blank", rel: "noopener noreferrer", tabIndex: -1 } : {})}
              aria-hidden
              className={`pointer-events-none absolute -top-1 z-20 -translate-x-1/2 border border-border bg-background px-2 py-1 shadow-sm whitespace-nowrap [@media(any-pointer:coarse)]:pointer-events-auto [@media(any-pointer:coarse)]:top-0 [@media(any-pointer:coarse)]:py-2.5 ${picked == null ? "hidden [@media(any-pointer:coarse)]:block" : ""}`}
              style={{ left: `clamp(3.75rem, ${activeLeft}%, calc(100% - 3.75rem))` }}
            >
              <p className="text-[9px] font-mono text-muted-foreground leading-none">
                {activeParts?.dayLabel} · {active.isHome ? "vs" : "@"} {active.oppAbbrev}
              </p>
              <p className="text-[11px] font-mono font-bold leading-tight tabular-nums">
                <span style={{ color: activeMargin > 0 ? UP_TEXT : activeMargin < 0 ? LOSS : undefined }}>
                  {activeMargin > 0 ? "W" : activeMargin < 0 ? "L" : "T"}
                </span>{" "}
                {active.own}–{active.opp}
                <span className="text-muted-foreground font-normal">
                  {activeMargin !== 0 ? ` (${activeMargin > 0 ? "+" : "−"}${Math.abs(activeMargin)})` : ""}
                </span>
              </p>
          </Readout>

          <div className="relative">

          {/* Zero line, drawn once across every month group so all bars share
              one baseline regardless of grouping */}
          <div
            className="absolute left-0 right-0 border-t border-dashed border-foreground/40 z-10 pointer-events-none"
            style={{ top: UP_H }}
          />

          <div
            className="flex items-stretch gap-2 sm:gap-3"
          >
            {groups.map((group) => (
              <div key={group.monthKey} className="flex flex-col" style={{ flexGrow: group.items.length, flexBasis: 0 }}>
                <div className="flex items-stretch gap-px">
                  {group.items.map(({ g, i }) => {
                    const margin = g.own - g.opp;
                    const h = px(margin);
                    const color = margin > 0 ? WIN : margin < 0 ? LOSS : TIE;
                    const label = `${easternParts(g.date)?.dayLabel ?? ""} ${g.isHome ? "vs" : "@"} ${g.oppAbbrev} — ${
                      margin > 0 ? "W" : margin < 0 ? "L" : "T"
                    } ${g.own}-${g.opp}`;
                    const bar = (
                      <>
                        <div style={{ height: UP_H }} className="flex items-end">
                          {margin >= 0 && (
                            <div className="w-full transition-opacity" style={{ height: h, backgroundColor: color, opacity: picked == null || picked === i ? 1 : 0.55 }} />
                          )}
                        </div>
                        <div style={{ height: DOWN_H }} className="flex items-start">
                          {margin < 0 && (
                            <div className="w-full transition-opacity" style={{ height: h, backgroundColor: color, opacity: picked == null || picked === i ? 1 : 0.55 }} />
                          )}
                        </div>
                      </>
                    );

                    const shared = {
                      className: "flex flex-col min-w-2 sm:min-w-1 flex-1 basis-0",
                      onMouseEnter: () => setHover(i),
                      onFocus: () => setHover(i),
                      onPointerDown: (e: React.PointerEvent) => {
                        firstTap.current = e.pointerType === "touch" && hover !== i;
                      },
                    };

                    return g.url ? (
                      <a
                        key={g.id}
                        {...shared}
                        href={g.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => {
                          const shows = firstTap.current;
                          firstTap.current = false;
                          // A key's click (detail 0) opens it, even after a touch that became a scroll.
                          if (!shows || e.detail === 0) return;
                          e.preventDefault();
                          setHover(i);
                        }}
                        aria-label={`${label} — open box score`}
                      >
                        {bar}
                      </a>
                    ) : (
                      <div key={g.id} {...shared} role="img" aria-label={label}>
                        {bar}
                      </div>
                    );
                  })}
                </div>
                {/* Month rule + label */}
                <div className="border-t border-border mt-1 pt-0.5">
                  <p className="text-[8px] font-mono uppercase tracking-wider text-muted-foreground/70 text-center truncate">
                    {group.monthLabel}
                  </p>
                </div>
              </div>
            ))}
          </div>
          </div>
        </div>
        </div>
      </div>
    </section>
  );
}
