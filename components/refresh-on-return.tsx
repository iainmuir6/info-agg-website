"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Long enough away that the page is worth reading again. */
const AWAY_MS = 5 * 60_000;

/** Reads the page again when the app comes back after a few minutes away: an installed app resumes on whatever it last
 *  drew. */
export function RefreshOnReturn() {
  const router = useRouter();

  useEffect(() => {
    let hiddenAt: number | null = document.visibilityState === "hidden" ? Date.now() : null;
    const onChange = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt != null && Date.now() - hiddenAt >= AWAY_MS) router.refresh();
      hiddenAt = null;
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, [router]);

  return null;
}
