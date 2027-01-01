import { easternDayKey } from "@/lib/format-date";

/** Keep only the latest quote per Eastern calendar day, sorted oldest first.
 *
 *  The intraday tier refreshes core tickers several times a day, so the raw rows hold several entries for today (and
 *  any other actively refreshed day). Without this a chart or table repeats near-duplicate points for one day instead
 *  of one clean point per trading day. Shared by /markets/[ticker] and the /scroll sparkline. */
export function latestPerDay<T extends { quote_timestamp: string }>(quotes: T[]): T[] {
  const byDay = new Map<string, T>();
  for (const q of quotes) {
    const day = easternDayKey(q.quote_timestamp);
    const existing = byDay.get(day);
    if (!existing || new Date(q.quote_timestamp).getTime() > new Date(existing.quote_timestamp).getTime()) {
      byDay.set(day, q);
    }
  }
  return Array.from(byDay.values()).sort(
    (a, b) => new Date(a.quote_timestamp).getTime() - new Date(b.quote_timestamp).getTime(),
  );
}

/** Longer than any weekend plus holiday the markets close for. */
const STALE_QUOTE_MS = 7 * 86_400_000;

/** Without the rows whose newest quote is over a week behind the newest of them all: a stock nobody follows any more
 *  keeps its last price forever. Measured against the other rows, so a sync that stops never empties the list. */
export function dropStaleQuotes<T extends { quote: { quote_timestamp: string } | null }>(rows: T[]): T[] {
  const time = (r: T) => (r.quote ? Date.parse(r.quote.quote_timestamp) : null);
  const newest = rows.reduce((max, r) => Math.max(max, time(r) ?? 0), 0);
  return rows.filter((r) => newest - (time(r) ?? newest) <= STALE_QUOTE_MS);
}
