// Command Center section registry — shared by the homepage (server) and the
// profile-page layout editor (client). Keys are persisted in
// info_agg.user_home_prefs, so renaming a key orphans saved prefs.

export type HomeSectionKey =
  | "ai_day"
  | "ai_week"
  | "stocks"
  | "etfs"
  | "forex"
  | "commodities"
  | "econ"
  | "crypto"
  | "stock_news"
  | "market_news"
  | "nyt"
  | "nyt_more"
  | "sports"
  | "spotify"
  | "podcasts"
  | "youtube"
  | "weather"
  | "calendar"
  | "country"
  | "onthisday"
  | "almanac";

export const HOME_SECTIONS: { key: HomeSectionKey; label: string }[] = [
  // The briefings lead: they are the "read this first" summary of everything
  // below them, and they are the only cards whose value decays if you scroll
  // past them to the raw feeds they summarise.
  { key: "ai_day", label: "Summary of the Day" },
  { key: "ai_week", label: "Summary of the Week" },
  { key: "stocks", label: "Stocks" },
  { key: "nyt", label: "NYT Top Stories" },
  { key: "sports", label: "Sports" },
  { key: "nyt_more", label: "NYT More Headlines" },
  { key: "market_news", label: "Market News" },
  { key: "etfs", label: "ETFs" },
  { key: "econ", label: "Economic Indicators" },
  { key: "stock_news", label: "Stock News" },
  { key: "crypto", label: "Crypto" },
  { key: "forex", label: "Forex" },
  { key: "commodities", label: "Commodities" },
  { key: "spotify", label: "Spotify" },
  { key: "podcasts", label: "Top Podcasts" },
  { key: "youtube", label: "YouTube" },
  // Misc sections are pinned to the END of the order on purpose. The masonry
  // assigns cards round-robin (item i -> column i % cols), so an item's row
  // within its column is floor(i / cols) — the only way to guarantee a card
  // sits at the BOTTOM of whatever column it lands in is for it to be among
  // the last `cols` items. Keeping all five here does that at any column count.
  { key: "weather", label: "Weather" },
  { key: "country", label: "Country of the Day" },
  { key: "onthisday", label: "On This Day" },
  { key: "calendar", label: "Calendar" },
  { key: "almanac", label: "Misc" },
];

// Deliberately interleaved: markets / news / sports alternate instead of
// all-markets-first, all-sports-last.
export const DEFAULT_HOME_ORDER: HomeSectionKey[] = HOME_SECTIONS.map((s) => s.key);

/** Every section in the order Home shows it, for a saved layout (null when none was saved). The layout editor lists the
 *  same order.
 *
 *  Sections added after a user saved their layout are spliced in at their DEFAULT_HOME_ORDER neighbourhood, not
 *  appended. Appending meant every new card landed at the bottom of the page for anyone with saved prefs, and no amount
 *  of reordering DEFAULT_HOME_ORDER could move it — the saved list won for every key it knew about, and the rest were
 *  dumped at the end. */
export function homeSectionOrder(savedOrder: string[] | null): string[] {
  const defaults: string[] = DEFAULT_HOME_ORDER;
  const result = [...new Set(savedOrder ?? [])].filter((k) => defaults.includes(k));
  if (result.length === 0) return [...defaults];
  defaults.forEach((key, at) => {
    if (result.includes(key)) return;
    // Anchor on the closest earlier default-order key already placed, so a new card appears where it was designed to
    // sit rather than last.
    const anchor = defaults.slice(0, at).findLast((k) => result.includes(k));
    result.splice(anchor === undefined ? 0 : result.indexOf(anchor) + 1, 0, key);
  });
  return result;
}

export function sectionLabel(key: string): string {
  return HOME_SECTIONS.find((s) => s.key === key)?.label ?? key;
}

/** Which nav category each Command Center section belongs to.
 *
 *  Drives the mobile nav filter: tapping SPORTS on the dashboard shows every
 *  sports card and hides the rest. Keys here must stay in step with NAV_LINKS
 *  in app/(public)/layout.tsx.
 */
export const SECTION_DOMAIN: Record<HomeSectionKey, string> = {
  // "brief" matches no NAV_LINKS entry, and that is the point: a briefing that
  // spans every domain belongs to none of them, so it shows on the unfiltered
  // dashboard and drops out when the reader narrows to one category.
  ai_day: "brief",
  ai_week: "brief",
  stocks: "markets",
  etfs: "markets",
  forex: "markets",
  commodities: "markets",
  crypto: "markets",
  econ: "markets",
  stock_news: "markets",
  market_news: "markets",
  nyt: "news",
  nyt_more: "news",
  sports: "sports",
  spotify: "media",
  podcasts: "media",
  youtube: "media",
  weather: "misc",
  calendar: "misc",
  country: "misc",
  onthisday: "misc",
  almanac: "misc",
};
