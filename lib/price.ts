import { UP_TEXT } from "@/lib/contrast";

/** How a price and a percent change are read and written, everywhere they show. Pure and client-safe. */

export const NO_VALUE = "—";

/** A stored number, or null when it is missing or unreadable (never a stand-in zero, never NaN). */
export function quoteNumber(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** An exchange rate is a ratio, not a dollar amount; under 10 it needs four places to move at all (USDEUR ~0.8628). */
export const priceDigits = (price: number, assetType: string | null | undefined): number =>
  assetType === "forex" && Math.abs(price) < 10 ? 4 : 2;

/** "$123.45"; an exchange rate is "0.8628" or "151.20"; a dash when there is no price. */
export function formatPrice(v: unknown, assetType: string | null | undefined): string {
  const n = quoteNumber(v);
  if (n == null) return NO_VALUE;
  return `${assetType === "forex" ? "" : "$"}${n.toFixed(priceDigits(n, assetType))}`;
}

/** "+1.20%", "-0.45%", or a dash. */
export function formatPercent(v: unknown): string {
  const n = quoteNumber(v);
  return n == null ? NO_VALUE : `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
}

/** Green up, red down, neutral when there is no change to show. */
export function changeColor(v: unknown): string {
  const n = quoteNumber(v);
  if (n == null) return "hsl(var(--muted-foreground))";
  return n >= 0 ? UP_TEXT : "hsl(0 72% 50%)";
}

/** Whether a tracked asset is a stock or a fund (not an exchange rate, a coin or a commodity). */
export const isStockOrFund = (assetType: string | null | undefined): boolean =>
  assetType === "stock" || assetType === "etf";
