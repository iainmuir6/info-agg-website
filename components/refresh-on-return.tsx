"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { serverReachable } from "@/lib/server-reachable";

/** Long enough away that the page is worth reading again. */
const AWAY_MS = 5 * 60_000;
const RETRY_MS = 10_000;

/**
 * Reads the page again when the app comes back to the front after a few minutes away, once the server answers: with
 * no signal the page stays as it was and is read again when the signal is back. Renders nothing.
 */
export function RefreshOnReturn() {
  const router = useRouter();
  useEffect(() => {
    let hiddenAt: number | null = document.visibilityState === "hidden" ? Date.now() : null;
    let due = false;
    let asking = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let gone = false;

    const refresh = async () => {
      if (!due || asking || document.visibilityState !== "visible") return;
      clearTimeout(timer);
      asking = true;
      const up = await serverReachable();
      asking = false;
      if (gone || !due) return;
      if (up && document.visibilityState === "visible") {
        due = false;
        router.refresh();
      } else {
        timer = setTimeout(refresh, RETRY_MS);
      }
    };
    const onChange = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt != null && Date.now() - hiddenAt >= AWAY_MS) due = true;
      hiddenAt = null;
      void refresh();
    };
    document.addEventListener("visibilitychange", onChange);
    window.addEventListener("online", refresh);
    return () => {
      gone = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onChange);
      window.removeEventListener("online", refresh);
    };
  }, [router]);
  return null;
}
