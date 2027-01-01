"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { goToSignIn, signedInUserId } from "@/lib/signed-in-user";
import { useServerState } from "@/components/use-server-state";
import { startSave } from "@/lib/saved-change";
import { TAP_Y } from "@/components/tap-area";
import { GOLD_TEXT } from "@/lib/contrast";

type Props = {
  stockId: string;
  ticker: string;
  initialFavorited: boolean;
  /** Signed-out visitors see nothing (favoriting requires an account) */
  signedIn: boolean;
};

/** Star toggle for a stock detail page — mirrors FavoriteTeamButton's
 *  error-checked toggle so a failed write can't optimistically lie. */
export function FavoriteStockButton({ stockId, ticker, initialFavorited, signedIn }: Props) {
  const [favorited, setFavorited] = useServerState(initialFavorited);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!signedIn) return null;

  async function toggle() {
    setBusy(true);
    const saveEnded = startSave();
    setError(null);
    try {
      const supabase = createClient();
      if (!(await signedInUserId(supabase))) return;
      if (favorited) {
        const { error: deleteError } = await supabase
          .from("watchlist_stocks")
          .delete()
          .eq("stock_id", stockId);
        if (deleteError) setError("Couldn't Save");
        else setFavorited(false);
      } else {
        // Same add path as /profile: a basket or tracked stock is just
        // favorited; any other is validated and tracked first, so a stock
        // auto-untracked when its last favorite went comes back quoted.
        const res = await fetch("/api/stocks/track", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ticker }),
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (res.ok) setFavorited(true);
        else if (res.status === 401) goToSignIn();
        // Only a refusal (unknown ticker, no room) has words of its own to show.
        else setError((res.status < 500 && data.error) || "Couldn't Save");
      }
    } catch {
      setError("Couldn't Save");
    } finally {
      saveEnded();
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-0.5">
      <button
        onClick={toggle}
        disabled={busy}
        title={favorited ? `Remove ${ticker} from favorites` : `Add ${ticker} to favorites`}
        className={`${TAP_Y} before:inset-x-0 relative text-[10px] font-mono tracking-wider uppercase border border-border px-2 py-0.5 hover:border-foreground transition-colors disabled:opacity-50`}
        style={favorited ? { color: GOLD_TEXT, borderColor: "hsl(45 90% 52%)" } : undefined}
      >
        {favorited ? "★ Favorited" : "☆ Favorite"}
      </button>
      {error && <p className="text-[9px] font-mono text-red-500">{error}</p>}
    </div>
  );
}
