"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { TickerShell } from "@/components/ticker-shell";
import { TickerHoverChart } from "@/components/ticker-hover-chart";
import { UP_TEXT } from "@/lib/contrast";

export type TickerItem = {
  label: string;
  value: string;
  change: number;
};

// Shared with the server-side initial fetch in app/(public)/layout.tsx
export const TICKER_MAG7 = ["AAPL", "GOOGL", "MSFT", "AMZN", "NVDA", "META", "TSLA"];
export const TICKER_ETFS = ["SPY", "QQQ", "DIA", "IWM", "VTI"];

const POLL_INTERVAL_MS = 60_000;

/* eslint-disable @typescript-eslint/no-explicit-any */
export function normalizeTickerRows(rows: any[], order: string[]): TickerItem[] {
  return (rows ?? [])
    .map((s: any) => {
      const quotes = (s.stock_quotes ?? []).sort(
        (a: any, b: any) => new Date(b.quote_timestamp).getTime() - new Date(a.quote_timestamp).getTime()
      );
      const latest = quotes[0];
      if (!latest) return null;
      return {
        label: s.ticker as string,
        value: `$${parseFloat(latest.current_price ?? 0).toFixed(2)}`,
        change: parseFloat(latest.percent_change ?? 0),
      };
    })
    .filter((x): x is TickerItem => x !== null)
    .sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label));
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export function NewsTickerClient({ items: initialItems }: { items: TickerItem[] }) {
  const [items, setItems] = useState<TickerItem[]>(initialItems);

  const refresh = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const supabase = createClient();
      const [equitiesRes, etfsRes] = await Promise.all([
        supabase
          .from("stocks")
          .select("ticker, stock_quotes(current_price, percent_change, quote_timestamp)")
          .in("ticker", TICKER_MAG7)
          .eq("is_active", true)
          .order("quote_timestamp", { ascending: false, referencedTable: "stock_quotes" })
          .limit(1, { referencedTable: "stock_quotes" }),
        supabase
          .from("stocks")
          .select("ticker, stock_quotes(current_price, percent_change, quote_timestamp)")
          .in("ticker", TICKER_ETFS)
          .eq("is_active", true)
          .order("quote_timestamp", { ascending: false, referencedTable: "stock_quotes" })
          .limit(1, { referencedTable: "stock_quotes" }),
      ]);
      const next = [
        ...normalizeTickerRows(equitiesRes.data ?? [], TICKER_MAG7),
        ...normalizeTickerRows(etfsRes.data ?? [], TICKER_ETFS),
      ];
      if (next.length > 0) setItems(next);
    } catch {
      // keep showing the last good snapshot
    }
  }, []);

  // Poll while the tab is visible; catch up immediately when it becomes visible
  useEffect(() => {
    // An empty server snapshot (a cold cache that failed) fills on mount, not a minute later.
    const first = initialItems.length === 0 ? window.setTimeout(refresh, 0) : undefined;
    const id = setInterval(refresh, POLL_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(first);
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, initialItems.length]);

  if (items.length === 0) return null;

  // Exactly two copies: the keyframe translates -50%, so the second copy
  // slides into the first copy's start position for a seamless loop.
  const looped = [...items, ...items];

  return (
    <TickerShell label="Markets" className="border-b border-border bg-secondary/30">
      <div
        className="animate-ticker flex items-center h-full gap-0"
        style={{ animationDuration: `${Math.max(30, items.length * 4)}s` }}
      >
        {looped.map((item, i) => {
          const isPos = item.change >= 0;
          return (
            <span
              key={i}
              className="inline-flex items-center leading-none gap-2 px-3 sm:px-4 shrink-0 transition-opacity duration-500"
              aria-hidden={i >= items.length}
            >
              {/* The wrapper carries the same size/leading as the sibling
                  spans so every item shares one line-box height and they sit
                  on a common centre line. */}
              <TickerHoverChart
                ticker={item.label}
                href={`/markets/${item.label}`}
                // Not `inert`: the copy scrolls past in plain sight, and its links still take a click.
                tabIndex={i >= items.length ? -1 : undefined}
                wrapperClassName="relative inline-flex items-center text-[10px] sm:text-xs leading-none"
                className="font-mono font-bold hover:underline"
              >
                {item.label}
              </TickerHoverChart>
              <span className="text-[10px] sm:text-xs font-mono text-muted-foreground tabular-nums">{item.value}</span>
              <span
                className="text-[10px] sm:text-xs font-mono tabular-nums"
                style={{ color: isPos ? UP_TEXT : "hsl(0 72% 50%)" }}
              >
                {isPos ? "▲" : "▼"} {Math.abs(item.change).toFixed(2)}%
              </span>
              <span className="text-muted-foreground/30">·</span>
            </span>
          );
        })}
      </div>
    </TickerShell>
  );
}
