// The market ticker's tickers and row normaliser. Pure, and deliberately NOT in the "use client" ticker component: a
// Server Component that imports a function from a "use client" module gets a reference it cannot call, so the layout's
// server snapshot threw and the ticker stayed empty until the browser filled it.
import type { SupabaseClient } from "@supabase/supabase-js";

export type TickerItem = {
  label: string;
  value: string;
  change: number;
};

const TICKER_MAG7 = ["AAPL", "GOOGL", "MSFT", "AMZN", "NVDA", "META", "TSLA"];
const TICKER_ETFS = ["SPY", "QQQ", "DIA", "IWM", "VTI"];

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

/** The ticker's quotes, for the server snapshot (app/(public)/layout.tsx) and the browser's poll alike. Throws when a
 *  read fails. */
export async function readMarketTicker(sb: SupabaseClient<any, any, any>): Promise<TickerItem[]> {
  const groups = await Promise.all(
    [TICKER_MAG7, TICKER_ETFS].map(async (tickers) => {
      const { data, error } = await sb
        .from("stocks")
        .select("ticker, stock_quotes(current_price, percent_change, quote_timestamp)")
        .in("ticker", tickers)
        .eq("is_active", true)
        .order("quote_timestamp", { ascending: false, referencedTable: "stock_quotes" })
        .limit(1, { referencedTable: "stock_quotes" });
      if (error) throw new Error(error.message);
      return normalizeTickerRows(data ?? [], tickers);
    }),
  );
  return groups.flat();
}
/* eslint-enable @typescript-eslint/no-explicit-any */
