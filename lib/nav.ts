// The way up from each page, for the phone Back (components/shell/back-button.tsx): the parent first, Home last. A page
// with no way back (a section page) gets an empty trail and keeps the logo.
import { leagueBySlug } from "@/lib/leagues";

export type Crumb = { href: string; label: string };

const HOME: Crumb = { href: "/", label: "Home" };
const MARKETS: Crumb = { href: "/markets", label: "Markets" };
const SPORTS: Crumb = { href: "/sports", label: "Sports" };
const PROFILE: Crumb = { href: "/profile", label: "Profile" };
const DASHBOARD: Crumb = { href: "/dashboard", label: "Dashboard" };

/** Every page above `pathname`, nearest first. Empty for the section pages and anything unknown. */
export function trailFor(pathname: string): Crumb[] {
  const parts = pathname.split("?")[0].split("/").filter(Boolean);
  const [a, b, c] = parts;
  if (!a) return [];
  if (a === "markets") return b && !c ? [MARKETS, HOME] : [];
  if (a === "summary" || a === "profile" || a === "scroll") return b ? [] : [HOME];
  if (a === "dashboard") {
    if (!b) return [PROFILE, HOME];
    if (b === "activity" && !c) return [DASHBOARD, PROFILE, HOME];
    return [];
  }
  // /{league} and /{league}/{team}: League pages sit under Sports (its cards link to them).
  const league = leagueBySlug(a);
  if (league) {
    if (!b) return [SPORTS, HOME];
    if (!c) return [{ href: `/${league.slug}`, label: league.label }, SPORTS, HOME];
  }
  return [];
}
