import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { GalleryVerticalEnd } from "lucide-react";
import { LOGO_SRC } from "@/lib/brand";
import { unstable_cache } from "next/cache";
import { CategoryNav } from "@/components/category-nav";
import { SectionFilterProvider } from "@/components/section-filter";
import { ProfileMenu } from "@/components/profile-menu";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { createClient, createStaticClient } from "@/lib/supabase/server";
import { FooterTickers } from "@/components/footer-tickers";
import { FooterGate } from "@/components/footer-gate";
import { EtlStatus } from "@/components/etl-status";
import { RefreshOnReturn } from "@/components/refresh-on-return";
import type { EtlSync } from "@/lib/etl-health";
import { HeaderDate } from "@/components/header-date";
import { ScrollChrome } from "@/components/shell/scroll-chrome";
import { HeaderHeight } from "@/components/shell/header-height";
import { MastheadMark } from "@/components/shell/masthead-mark";
import "../back-menu.css";
import { readSportsTicker, type SportsTickerItem } from "@/lib/sports-ticker";
import {
  normalizeTickerRows,
  TICKER_MAG7,
  TICKER_ETFS,
  type TickerItem,
} from "@/components/news-ticker-client";
import { APP_TIME_ZONE } from "@/lib/format-date";

// Initial ticker snapshot — cached and revalidated by the ETL webhook
// (POST /api/revalidate); the client component then polls on its own.
const getTickerItems = unstable_cache(
  async (): Promise<TickerItem[]> => {
    const supabase = createStaticClient();
    try {
      const [equitiesRes, etfsRes] = await Promise.all([
        supabase
          .from("stocks")
          .select(`ticker, stock_quotes(current_price, percent_change, quote_timestamp)`)
          .in("ticker", TICKER_MAG7)
          .eq("is_active", true)
          .order("quote_timestamp", { ascending: false, referencedTable: "stock_quotes" })
          .limit(1, { referencedTable: "stock_quotes" }),
        supabase
          .from("stocks")
          .select(`ticker, stock_quotes(current_price, percent_change, quote_timestamp)`)
          .in("ticker", TICKER_ETFS)
          .eq("is_active", true)
          .order("quote_timestamp", { ascending: false, referencedTable: "stock_quotes" })
          .limit(1, { referencedTable: "stock_quotes" }),
      ]);
      return [
        ...normalizeTickerRows(equitiesRes.data ?? [], TICKER_MAG7),
        ...normalizeTickerRows(etfsRes.data ?? [], TICKER_ETFS),
      ];
    } catch {
      return [];
    }
  },
  ["ticker-items"],
  { tags: ["etl-data"], revalidate: 300 },
);

// Sports ticker snapshot — games from the last 36h / next 24h
const getSportsTickerItems = unstable_cache(
  async (): Promise<SportsTickerItem[]> => {
    try {
      return await readSportsTicker(createStaticClient());
    } catch (e) {
      console.error("[ticker] sports read failed:", e instanceof Error ? e.message : e);
      return [];
    }
  },
  ["sports-ticker-items-v3"],
  { tags: ["etl-data"], revalidate: 120 },
);

// Header sync dot: the latest good etl_runs row, however many failures came after it. Only the finish time is cached;
// its age and color are worked out where they are shown (components/etl-status.tsx).
const getEtlSync = unstable_cache(
  async (): Promise<EtlSync> => {
    const none: EtlSync = { finishedAt: null, onlyFailures: false };
    try {
      const supabase = createStaticClient();
      const { data, error } = await supabase
        .from("etl_runs")
        .select("finished_at")
        .in("status", ["success", "partial"])
        .not("finished_at", "is", null)
        .order("finished_at", { ascending: false })
        .limit(1);
      if (error) return none;
      const lastFinished = data?.[0];
      if (lastFinished) return { finishedAt: lastFinished.finished_at as string, onlyFailures: false };
      const { data: failed } = await supabase
        .from("etl_runs")
        .select("status")
        .eq("status", "failed")
        .limit(1);
      return { finishedAt: null, onlyFailures: !!failed?.length };
    } catch {
      return none;
    }
  },
  ["etl-sync"],
  { tags: ["etl-data"], revalidate: 60 },
);

// `domain` ties each link to the Command Center sections it covers, so a tap
// on a phone can filter the dashboard instead of navigating (see CategoryNav
// and SECTION_DOMAIN in lib/home-sections.ts).
const NAV_LINKS = [
  { href: "/news", label: "NEWS", accent: "hsl(220 90% 52%)", domain: "news" },
  { href: "/sports", label: "SPORTS", accent: "hsl(25 95% 50%)", domain: "sports" },
  { href: "/markets", label: "MARKETS", accent: "hsl(142 65% 42%)", domain: "markets" },
  { href: "/media", label: "MEDIA", accent: "hsl(340 78% 50%)", domain: "media" },
  { href: "/misc", label: "MISC", accent: "hsl(265 70% 55%)", domain: "misc" },
];

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  // Server renders Eastern time (it has no visitor timezone); HeaderDate
  // swaps in the reader's own timezone on the client.
  const now = new Date();
  const dateStr = now
    .toLocaleDateString("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: APP_TIME_ZONE,
    })
    .toUpperCase();
  const dateStrShort = now
    .toLocaleDateString("en-US", {
      weekday: "short",
      year: "numeric",
      month: "short",
      day: "numeric",
      timeZone: APP_TIME_ZONE,
    })
    .toUpperCase();

  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const isAuthenticated = !!claimsData?.claims;

  // Profile bubble: FL initials when a display name is set, first two email
  // characters otherwise.
  const displayName = (
    claimsData?.claims?.user_metadata as { display_name?: string } | undefined
  )?.display_name?.trim();
  let bubbleInitials: string | undefined;
  if (displayName) {
    const parts = displayName.split(/\s+/);
    bubbleInitials = (
      parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")
    ).toUpperCase();
  }
  bubbleInitials ??=
    (claimsData?.claims?.email as string | undefined)?.slice(0, 2).toUpperCase() ?? "??";

  return (
    // The nav sets the mobile dashboard filter and the card list inside
    // `children` reads it, so the provider has to sit above both.
    <SectionFilterProvider>
    <div className="min-h-screen bg-background flex flex-col">
      {/* Header: fixed at every width, the page padded under it (--site-header-h), never `sticky` (it shakes on a
          phone and shimmers at fractional scale: app-stack pinned-chrome.md). The strip behind it frosts from the first
          pixel of scroll. On a phone, as NYT does, scrolling down slides the masthead row away and leaves the five sections
          pinned at the top; any scroll up brings it back (ScrollChrome, app/globals.css "Scroll chrome"). */}
      <RefreshOnReturn />
      <ScrollChrome />
      <HeaderHeight />
      <header data-site-header="" className="fixed inset-x-0 top-0 z-50 border-b border-border">
        <span aria-hidden className="site-strip pointer-events-none absolute inset-0 -z-10" />
        {/* Masthead */}
        <div data-masthead="" className="px-4 sm:px-6 py-3 flex items-center justify-between gap-3 border-b border-border">
          {/* Phones show the glass Back here on a page with a way up (MastheadMark); the logo otherwise. */}
          <MastheadMark>
            {/* Takes the row's leftover width, so a narrow phone drops the short date, then INFO HUB, rather than
                wrapping or clipping them beside the controls (app/globals.css "Masthead fit"). */}
            <div data-masthead-mark="">
            <Link href="/" className="flex w-fit items-center gap-2 sm:gap-2.5 group">
              {/* The mark the installed app uses, so the masthead and the
                  home-screen icon agree. Decorative: the wordmark beside it
                  already names the site. */}
              <Image
                src={LOGO_SRC}
                alt=""
                width={36}
                height={36}
                priority
                className="w-7 h-7 sm:w-9 sm:h-9 shrink-0 group-hover:opacity-80 transition-opacity"
              />
              <span className="flex flex-col min-w-0">
                <span
                  data-masthead-wordmark=""
                  className="whitespace-nowrap text-lg sm:text-xl font-black tracking-tighter leading-none group-hover:opacity-80 transition-opacity"
                  style={{ fontFamily: "Georgia, serif" }}
                >
                  INFO HUB
                </span>
                <HeaderDate initialLong={dateStr} initialShort={dateStrShort} />
              </span>
            </Link>
            </div>
          </MastheadMark>

          <div className="flex items-center gap-2.5 sm:gap-4 shrink-0" data-scroll-hide="">
            {/* The ETL dot and the footer tickers read cached data, but a cold
                start still pays for each read; neither is worth holding the
                page's skeleton for, so they stream in behind it. */}
            <Suspense fallback={<div className="w-1.5 h-1.5" />}>
              <SyncStatus phoneAge={isAuthenticated} />
            </Suspense>
            {/* The full-screen card feed (/scroll), signed in or out. Same circle as the profile bubble beside it. */}
            <Link
              href="/scroll"
              aria-label="Scroll"
              className="flex items-center justify-center w-7 h-7 rounded-full border border-border text-muted-foreground hover:text-foreground hover:border-foreground transition-colors"
            >
              <GalleryVerticalEnd className="w-3.5 h-3.5" aria-hidden />
            </Link>
            {!isAuthenticated ? (
              <Link
                href="/auth/login"
                className="text-[10px] font-mono tracking-widest uppercase text-muted-foreground hover:text-foreground border border-border px-3 py-1.5 hover:border-foreground transition-colors"
              >
                Sign In
              </Link>
            ) : (
              /* On a phone the bubble opens a menu with the theme and Profile (Iain, 2026-12-09). */
              <ProfileMenu initials={bubbleInitials} />
            )}
            {/* Signed in, a phone keeps the theme inside the profile menu instead. */}
            <div className={isAuthenticated ? "max-sm:hidden" : undefined}>
              <ThemeSwitcher />
            </div>
          </div>
        </div>

        {/* Category nav — evenly spaced on mobile, left-aligned from sm up */}
        <CategoryNav links={NAV_LINKS} />
      </header>

      <div aria-hidden className="h-[var(--site-header-h,105px)] shrink-0" />
      <main className="flex-1">{children}</main>

      <Suspense fallback={null}>
        <Footer />
      </Suspense>
    </div>
    </SectionFilterProvider>
  );
}

async function SyncStatus({ phoneAge }: { phoneAge: boolean }) {
  const sync = await getEtlSync();
  return <EtlStatus sync={sync} now={new Date().getTime()} phoneAge={phoneAge} />;
}

async function Footer() {
  const [quotes, games] = await Promise.all([getTickerItems(), getSportsTickerItems()]);
  return (
    <FooterGate>
      <FooterTickers quotes={quotes} games={games} />
    </FooterGate>
  );
}
