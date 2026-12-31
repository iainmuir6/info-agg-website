"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { readMarketTicker, type TickerItem } from "@/lib/market-ticker";
import { TickerShell } from "@/components/ticker-shell";
import { TickerHoverChart } from "@/components/ticker-hover-chart";
import { changeColor, NO_VALUE } from "@/lib/price";

const POLL_INTERVAL_MS = 60_000;

export function NewsTickerClient({ items: initialItems }: { items: TickerItem[] }) {
  const [items, setItems] = useState<TickerItem[]>(initialItems);

  const refresh = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const next = await readMarketTicker(createClient());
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
                style={{ color: changeColor(item.change) }}
              >
                {item.change == null ? NO_VALUE : `${item.change >= 0 ? "▲" : "▼"} ${Math.abs(item.change).toFixed(2)}%`}
              </span>
              <span className="text-muted-foreground/30">·</span>
            </span>
          );
        })}
      </div>
    </TickerShell>
  );
}
