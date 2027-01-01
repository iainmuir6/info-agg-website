"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { signedInUserId } from "@/lib/signed-in-user";
import { useServerState } from "@/components/use-server-state";
import { startSave } from "@/lib/saved-change";
import { TAP_Y } from "@/components/tap-area";
import { GOLD_TEXT } from "@/lib/contrast";

type Props = {
  leagueId: string;
  teamName: string;
  initialFavorited: boolean;
  /** Signed-out visitors see nothing (favoriting requires an account) */
  signedIn: boolean;
};

export function FavoriteTeamButton({ leagueId, teamName, initialFavorited, signedIn }: Props) {
  const [favorited, setFavorited] = useServerState(initialFavorited);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  if (!signedIn) return null;

  async function toggle() {
    setBusy(true);
    const saveEnded = startSave();
    setError(null);
    try {
      const supabase = createClient();
      const userId = await signedInUserId(supabase);
      if (!userId) return;
      if (favorited) {
        const { error: deleteError } = await supabase
          .from("watchlist_teams")
          .delete()
          .eq("league_id", leagueId)
          .eq("team_name", teamName);
        if (deleteError) {
          setError("Couldn't Save");
        } else {
          setFavorited(false);
        }
      } else {
        const { error: insertError } = await supabase
          .from("watchlist_teams")
          .insert({ user_id: userId, league_id: leagueId, team_name: teamName });
        // 23505: already saved, from another tab or device.
        const already = insertError?.code === "23505";
        if (insertError && !already) {
          setError("Couldn't Save");
        } else {
          setFavorited(true);
          if (already) router.refresh();
        }
      }
    } catch {
      setError("Couldn't Save");
    } finally {
      saveEnded();
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        onClick={toggle}
        disabled={busy}
        title={favorited ? "Remove from favorites" : "Add to favorites"}
        className={`${TAP_Y} before:inset-x-0 relative text-sm font-mono border border-border px-2 py-1 hover:border-foreground transition-colors disabled:opacity-50`}
        style={favorited ? { color: GOLD_TEXT, borderColor: "hsl(45 90% 52%)" } : undefined}
      >
        {favorited ? "★ Favorited" : "☆ Favorite"}
      </button>
      {error && <p className="text-[10px] font-mono text-red-500">{error}</p>}
    </div>
  );
}
