"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { LineChart, type ChartPoint } from "@/components/line-chart";
import { formatQuoteDay } from "@/lib/format-date";
import { formatPercent, formatPrice, priceDigits, quoteNumber } from "@/lib/price";
import { hasRealMouse } from "@/lib/real-mouse";
import { latestPerDay } from "@/lib/quotes";
import { accentText } from "@/lib/contrast";

type Cached = {
  points: ChartPoint[];
  price: number | null;
  pct: number | null;
  name: string | null;
  assetType: string | null;
  /** When it was read. */
  at: number;
};

const cache = new Map<string, Cached>();
/** Read again on the next hover after this long, the pace the tickers themselves are read at. */
const FRESH_MS = 60_000;

/** Days the chart draws, one quote each. */
const CHART_POINTS = 40;
/** The syncs store up to 16 quotes a day (vercel.json), so this many rows fill the chart. */
const CHART_ROWS = CHART_POINTS * 16;

const CARD_W = 260;
/** Only used to decide which side has room; the popup is anchored with a
 *  transform so its real height doesn't need to be known. */
const EST_H = 190;

/**
 * Wraps a ticker. On hover (or keyboard focus) it reads recent quote history,
 * keeps it for a minute, and shows a small popup chart.
 *
 * The popup renders through a portal with fixed positioning: card bodies use
 * `overflow-hidden` so they can collapse, which would clip an absolutely
 * positioned popup inside the card. Fixed + portal escapes every ancestor
 * clipping and scrolling context.
 */
export function TickerHoverChart({
  ticker,
  children,
  className,
  href,
  wrapperClassName,
  displayName,
  tabIndex,
}: {
  ticker: string;
  children: React.ReactNode;
  className?: string;
  href?: string;
  wrapperClassName?: string;
  /** Heading text when the raw ticker is not the useful name — forex passes
   *  "USD to Euro" for USDEUR. Defaults to the ticker. */
  displayName?: string;
  /** -1 for a repeated copy that the keyboard should skip. */
  tabIndex?: number;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; above: boolean } | null>(null);
  /** The last read, by ticker: a news row can be handed another story, and another ticker, while this stays mounted. */
  const [read, setRead] = useState<{ ticker: string; state: "done" | "failed" } | null>(null);
  const failed = read?.ticker === ticker && read.state === "failed";
  const data = cache.get(ticker) ?? null;
  const anchorRef = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const place = useCallback(() => {
    const el = anchorRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    // Flush against the hovered cell — no gap, so the cursor can travel from
    // the row onto the popup without crossing dead space and dismissing it.
    // Anchoring with translateY(-100%) when above means the popup's actual
    // height never has to be measured.
    const above = r.top >= EST_H;
    const left = Math.min(
      Math.max(8, r.left + r.width / 2 - CARD_W / 2),
      window.innerWidth - CARD_W - 8,
    );
    setPos({ left, top: above ? r.top : r.bottom, above });
  }, []);

  const load = useCallback(async () => {
    const held = cache.get(ticker);
    if (held && Date.now() - held.at < FRESH_MS) return;
    // Asked again: the last try's failure makes way for the loading block.
    setRead(null);
    try {
      const supabase = createClient();
      const { data: row, error } = await supabase
        .from("stocks")
        .select("name, asset_type, stock_quotes(current_price, percent_change, quote_timestamp)")
        .eq("ticker", ticker)
        .order("quote_timestamp", { ascending: false, referencedTable: "stock_quotes" })
        .limit(CHART_ROWS, { referencedTable: "stock_quotes" })
        .maybeSingle();
      if (error) throw error;

      /* eslint-disable @typescript-eslint/no-explicit-any */
      const assetType = ((row as any)?.asset_type as string | null) ?? null;
      const quotes = latestPerDay(((row as any)?.stock_quotes ?? []) as any[]).slice(-CHART_POINTS);
      const points: ChartPoint[] = quotes.flatMap((q) => {
        const value = quoteNumber(q.current_price);
        return value == null ? [] : [{ label: formatQuoteDay(q.quote_timestamp, assetType), value }];
      });
      const last = quotes[quotes.length - 1];
      const payload: Cached = {
        points,
        price: quoteNumber(last?.current_price),
        pct: quoteNumber(last?.percent_change),
        name: ((row as any)?.name as string | null) ?? null,
        assetType,
        at: Date.now(),
      };
      /* eslint-enable @typescript-eslint/no-explicit-any */
      cache.set(ticker, payload);
      setRead({ ticker, state: "done" });
    } catch {
      // Said, and not remembered: an old price is not passed off as now's, and the next hover asks again.
      cache.delete(ticker);
      setRead({ ticker, state: "failed" });
    }
  }, [ticker]);

  useEffect(() => {
    // Sets state only once the read has answered.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (open) void load();
  }, [open, load]);

  function show() {
    if (!hasRealMouse()) return;
    cancelClose();
    // Short delay so sweeping the cursor across a row doesn't fire a fetch.
    timer.current = setTimeout(() => {
      place();
      setOpen(true);
    }, 160);
  }

  // Close on a short delay so moving the cursor from the row onto the popup
  // keeps it open; entering the popup cancels the pending close.
  function hide() {
    if (timer.current) clearTimeout(timer.current);
    closeTimer.current = setTimeout(() => setOpen(false), 120);
  }

  function cancelClose() {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }

  useEffect(() => {
    if (!open) return;
    const onScroll = () => place();
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open, place]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);

  const pct = data?.pct ?? null;
  const up = (pct ?? 0) >= 0;
  const color = up ? "hsl(142 65% 42%)" : "hsl(0 72% 50%)";

  const popup =
    open && pos ? (
      <div
        role="tooltip"
        className="fixed z-[100] border border-border bg-background shadow-lg"
        style={{
          left: pos.left,
          top: pos.top,
          width: CARD_W,
          transform: pos.above ? "translateY(-100%)" : undefined,
        }}
        onMouseEnter={cancelClose}
        onMouseLeave={hide}
      >
        <div className="flex items-baseline justify-between gap-2 px-2 py-1 border-b border-border">
          <span className="text-[11px] font-mono font-black">{displayName ?? ticker}</span>
          {data?.price != null && (
            <span className="text-[11px] font-mono tabular-nums">
              {formatPrice(data.price, data.assetType)}
              {pct != null && (
                <span className="ml-1 font-bold" style={{ color: accentText(color) }}>
                  {formatPercent(pct)}
                </span>
              )}
            </span>
          )}
        </div>
        {data?.name && (
          <p className="px-2 pt-1 text-[9px] text-muted-foreground truncate">{data.name}</p>
        )}
        <div className="px-1 pb-1">
          {!data && !failed ? (
            <div className="h-[130px] animate-pulse bg-secondary" />
          ) : data && data.points.length >= 2 ? (
            <LineChart
              points={data.points}
              height={130}
              precision={priceDigits(data.price ?? 0, data.assetType)}
              color={color}
              ariaLabel={`${displayName ?? ticker} recent price history`}
            />
          ) : (
            <p className="text-[10px] font-mono text-muted-foreground py-8 text-center">
              {data ? "No Price History Yet" : "Couldn\u2019t Load Prices"}
            </p>
          )}
        </div>
      </div>
    ) : null;

  return (
    <span
      ref={anchorRef}
      // inline-flex + items-center, not inline-block: the wrapper has no
      // font-size of its own, so it inherits the container's larger one and
      // its line box is taller than the text inside. With inline-block that
      // text sits on the taller strut's baseline and renders visibly lower
      // than sibling items that carry the small size directly.
      className={`tap-row ${wrapperClassName ?? "relative inline-flex items-center"}`}
      onMouseEnter={show}
      onMouseLeave={hide}
      // The popup is a child here in React's eyes, so coming back from it onto the ticker is no `mouseenter`; `mouseover`
      // still fires, after the popup's leave, and calls off the close that leave began.
      onMouseOver={cancelClose}
      data-chart-open={open || undefined}
      onFocus={() => {
        if (!hasRealMouse()) return;
        place();
        setOpen(true);
      }}
      onBlur={hide}
    >
      {href ? (
        <Link href={href} className={className} tabIndex={tabIndex}>
          {children}
        </Link>
      ) : (
        <span className={className}>{children}</span>
      )}
      {typeof document !== "undefined" && popup
        ? createPortal(popup, document.body)
        : null}
    </span>
  );
}
