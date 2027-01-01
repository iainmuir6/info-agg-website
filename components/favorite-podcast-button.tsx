"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { signedInUserId } from "@/lib/signed-in-user";
import { useServerState } from "@/components/use-server-state";
import { startSave } from "@/lib/saved-change";
import { TAP } from "@/components/tap-area";
import { cn } from "@/lib/utils";

type Props = {
  showId: string;
  name: string;
  imageUrl: string | null;
  initialFavorited: boolean;
  signedIn: boolean;
  className?: string;
};

/** Compact star toggle for a podcast tile/row. It turns at once and turns back
 *  when the save fails, so it never stays on a favorite that was not saved. */
export function FavoritePodcastButton({ showId, name, imageUrl, initialFavorited, signedIn, className }: Props) {
  const [favorited, setFavorited] = useServerState(initialFavorited);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const router = useRouter();

  if (!signedIn) return null;

  async function toggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const was = favorited;
    setBusy(true);
    const saveEnded = startSave();
    setFailed(false);
    setFavorited(!was);
    try {
      const supabase = createClient();
      const userId = await signedInUserId(supabase);
      if (!userId) return setFavorited(was);
      const { error } = was
        ? await supabase.from("watchlist_podcasts").delete().eq("show_id", showId)
        : await supabase
            .from("watchlist_podcasts")
            .insert({ user_id: userId, show_id: showId, name, image_url: imageUrl });
      // 23505: already saved, from another tab or device. The star stays on and the page catches up.
      if (!was && error?.code === "23505") return router.refresh();
      if (error) throw error;
    } catch {
      setFavorited(was);
      setFailed(true);
    } finally {
      saveEnded();
      setBusy(false);
    }
  }

  return (
    <button
      onClick={toggle}
      disabled={busy}
      aria-label={`Favorite ${name}`}
      aria-pressed={favorited}
      title={favorited ? "Remove from favorites" : "Add to favorites"}
      className={cn(TAP, "relative text-sm leading-none disabled:opacity-50", className)}
      style={{ color: favorited ? "hsl(45 90% 52%)" : "hsl(var(--muted-foreground))" }}
    >
      {favorited ? "★" : "☆"}
      {failed && (
        <span
          role="alert"
          className="absolute right-full top-1/2 mr-1 -translate-y-1/2 whitespace-nowrap border border-border bg-background px-1.5 py-1 text-[9px] font-mono leading-none text-red-500"
        >
          Couldn&apos;t Save
        </span>
      )}
    </button>
  );
}
