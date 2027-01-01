"use client";

import { Children, useEffect } from "react";
import Link from "next/link";
import { MasonryColumns, type PackHint } from "@/components/masonry-columns";
import { useSectionFilter } from "@/components/section-filter";
import { TAP_Y } from "@/components/tap-area";
import { accentText } from "@/lib/contrast";

export type CardMeta = {
  section: string;
  /** Nav category this card belongs to — "markets", "sports", … */
  domain: string;
  label: string;
  href: string;
  accent: string;
};

/** Where a filtered category's ↗ leads, and what the bar is titled. */
const DOMAIN_META: Record<string, { label: string; href: string; accent: string }> = {
  news: { label: "News", href: "/news", accent: "hsl(220 90% 52%)" },
  sports: { label: "Sports", href: "/sports", accent: "hsl(25 95% 50%)" },
  markets: { label: "Markets", href: "/markets", accent: "hsl(142 65% 42%)" },
  media: { label: "Media", href: "/media", accent: "hsl(340 78% 50%)" },
  misc: { label: "Misc", href: "/misc", accent: "hsl(265 70% 55%)" },
};

/**
 * Command Center card list, with the phone-only category filter.
 *
 * The filter is driven by the nav (see CategoryNav): tapping SPORTS on a phone
 * narrows the dashboard to the sports cards rather than leaving the page. This
 * component only reads that state and renders the matching subset, plus a bar
 * carrying ↗ through to the category's own page.
 *
 * Desktop is untouched — the multi-column grid already shows everything, so
 * filtering would only get in the way.
 */
export function CommandCenterCards({
  meta,
  weights,
  hints,
  children,
}: {
  meta: CardMeta[];
  weights: number[];
  hints?: PackHint[];
  children: React.ReactNode;
}) {
  const { active, setActive } = useSectionFilter();

  const items = Children.toArray(children);
  const domain = active ? DOMAIN_META[active] : undefined;

  // Escape is the conventional way out of a filtered view on a keyboard.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActive(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, setActive]);

  // One tree, filtered or not: the cards that do not match are hidden where they stand, so none is rebuilt and each
  // keeps its folded or opened state.
  return (
    <>
      {domain && (
        // Fixed right under the header at every scroll position, never `sticky` (it shakes on a phone). Its place in the
        // page is that same line, the wrapper taking back the page's top padding, so nothing has to carry it there.
        <div className="-mt-3 mb-2 h-[30px]">
          <div
            data-under-header=""
            className="fixed inset-x-0 top-[var(--site-header-h,105px)] z-20 flex h-[30px] items-center gap-2 border-b border-border bg-background/95 px-3 backdrop-blur before:pointer-events-none before:absolute before:inset-x-0 before:-top-0.5 before:h-0.5 before:bg-inherit"
          >
            <button
              onClick={() => setActive(null)}
              className={`${TAP_Y} before:inset-x-0 relative text-[10px] font-mono uppercase tracking-wider text-muted-foreground transition-colors hover:text-foreground`}
            >
              ← All cards
            </button>
            {/* One tap target: the words say where it goes, the box is the
                pop-out affordance. A card count added nothing the cards below
                did not already show. */}
            <Link
              href={domain.href}
              aria-label={`Open the ${domain.label} page`}
              className={`${TAP_Y} before:inset-x-0 relative ml-auto flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider transition-colors hover:opacity-80`}
              style={{ color: accentText(domain.accent) }}
            >
              All {domain.label}
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-border text-[10px]">
                ↗
              </span>
            </Link>
          </div>
        </div>
      )}
      {/* A category with no cards right now (every league out of season, say) says so rather than silently showing the
          whole dashboard back. */}
      {domain && !meta.some((m) => m.domain === active) && (
        <p className="border border-border p-8 text-center text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
          No {domain.label} cards right now
        </p>
      )}
      <MasonryColumns weights={weights} hints={hints} hidden={domain ? meta.map((m) => m.domain !== active) : undefined}>
        {items}
      </MasonryColumns>
    </>
  );
}
