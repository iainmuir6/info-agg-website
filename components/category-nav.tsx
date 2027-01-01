"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CategoryTabRow, CategoryTabUnderline, categoryTabClass } from "@/components/category-tabs";
import { useSectionFilter } from "@/components/section-filter";
import { accentText } from "@/lib/contrast";
import { leagueBySlug } from "@/lib/leagues";
import { cn } from "@/lib/utils";

export type NavLink = { href: string; label: string; accent: string; domain: string };

/** The tab a page sits under: its own first segment (/markets/AAPL is Markets), or Sports for a league or team page. */
function sectionOf(pathname: string): string {
  const first = pathname.split("/")[1] ?? "";
  return leagueBySlug(first) ? "/sports" : `/${first}`;
}

/**
 * Category nav. On a phone, while on the dashboard, a tap filters the
 * dashboard to that category instead of navigating away — the active label
 * lights up in its accent colour, and tapping it again clears the filter.
 *
 * Everywhere else (desktop, or any page that is not the dashboard) these stay
 * ordinary links, so the nav never loses its primary job.
 */
export function CategoryNav({ links }: { links: NavLink[] }) {
  const pathname = usePathname();
  const { active, setActive, isMobile } = useSectionFilter();
  const onDashboard = pathname === "/";
  const filtering = isMobile && onDashboard;
  const here = sectionOf(pathname);

  return (
    <CategoryTabRow>
      {links.map((item) => {
        const isHere = here === item.href;
        const isActive = isHere || (filtering && active === item.domain);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={
              filtering
                ? (e) => {
                    e.preventDefault();
                    setActive(item.domain);
                    // The list just changed length: start at its top, under the header.
                    window.scrollTo({ top: 0 });
                  }
                : undefined
            }
            aria-pressed={filtering ? isActive : undefined}
            aria-current={isHere ? "page" : undefined}
            className={categoryTabClass(isActive, cn("group", !isActive && "hover:text-foreground"))}
            style={isActive ? { color: accentText(item.accent) } : undefined}
          >
            {item.label}
            <CategoryTabUnderline accent={item.accent} active={isActive} className={isActive ? undefined : "group-hover:scale-x-100"} />
          </Link>
        );
      })}
    </CategoryTabRow>
  );
}
