import type { Metadata, Viewport } from "next";
import { redirect } from "next/navigation";
import { ScrollDeck } from "@/components/scroll/scroll-deck";
import { loadInitialDeck } from "@/lib/scroll/load";
import { createClient } from "@/lib/supabase/server";
import "../../back-menu.css";

export const metadata: Metadata = { title: "Scroll" };

/** The root viewport plus viewport-fit=cover, here only: without it env(safe-area-inset-*) is 0, and the deck's
 *  insets (clear of the status bar and home indicator) do nothing. The rest of the site keeps the root viewport. */
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, viewportFit: "cover" };

/** /scroll: the full-screen card feed, signed-in only. The proxy (PRIVATE_PREFIXES) gates it at the edge and this
 *  checks again, as /profile does. Outside (public)'s layout on purpose: no masthead, nav or footer tickers. */
export default async function ScrollPage() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/auth/login?next=%2Fscroll");
  const userId = data.claims.sub as string;
  const initial = await loadInitialDeck(supabase, userId);
  // Keyed by the load's anchor so a refresh (Retry after a failed first page) starts a fresh deck.
  return <ScrollDeck key={initial.anchor} initial={initial} userId={userId} />;
}
