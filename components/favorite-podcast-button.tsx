"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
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
  const [favorited, setFavorited] = useState(initialFavorited);
  const [busy, setBusy] = useState(false);

  if (!signedIn) return null;

  async function toggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const was = favorited;
    setBusy(true);
    setFavorited(!was);
    try {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("not signed in");
      const { error } = was
        ? await supabase.from("watchlist_podcasts").delete().eq("show_id", showId)
        : await supabase
            .from("watchlist_podcasts")
            .insert({ user_id: user.id, show_id: showId, name, image_url: imageUrl });
      if (error) throw error;
    } catch {
      setFavorited(was);
    } finally {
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
    </button>
  );
}
