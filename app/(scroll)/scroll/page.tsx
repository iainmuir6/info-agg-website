import type { Metadata, Viewport } from "next";
import { RefreshOnReturn } from "@/components/refresh-on-return";
import { ScrollDeck } from "@/components/scroll/scroll-deck";
import { loadInitialDeck, loadPublicDeck } from "@/lib/scroll/load";
import { createClient } from "@/lib/supabase/server";
import "../../back-menu.css";

export const metadata: Metadata = { title: "Scroll" };

/** The root viewport plus viewport-fit=cover, here only: without it env(safe-area-inset-*) is 0, and the deck's
 *  insets (clear of the status bar and home indicator) do nothing. The rest of the site keeps the root viewport. */
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, viewportFit: "cover" };

/** /scroll: the full-screen card feed, open to everyone (Iain, 2026-12-28). Signed in, favorites lead; signed out, one
 *  shared cached deck. Outside (public)'s layout on purpose: no masthead, nav or footer tickers. */
export default async function ScrollPage() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = (data?.claims?.sub as string | undefined) ?? null;
  const initial = userId ? await loadInitialDeck(supabase, userId) : await loadPublicDeck();
  // Keyed by the load's anchor so a refresh (Retry after a failed first page, or a return after minutes away) starts a
  // fresh deck, which restores the reader's place from the session.
  return (
    <>
      <RefreshOnReturn />
      <ScrollDeck key={initial.anchor} initial={initial} userId={userId} />
    </>
  );
}
