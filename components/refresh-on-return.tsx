"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AWAY_MS } from "@/lib/away";
import { backAfterSave, leaveMidSave, onRereadDue, rereadDone, rereadDue } from "@/lib/saved-change";
import { serverReachable } from "@/lib/server-reachable";

const RETRY_MS = 10_000;

/**
 * Reads the page again when the app comes back to the front after a few minutes away, once the server answers: with
 * no signal the page stays as it was and is read again when the signal is back. The same after Back to a page from
 * before a favorite or a layout was saved (lib/saved-change.ts). Renders nothing.
 */
export function RefreshOnReturn() {
  const router = useRouter();
  const pathname = usePathname();
  useEffect(leaveMidSave, [pathname]);
  useEffect(() => {
    let hiddenAt: number | null = document.visibilityState === "hidden" ? Date.now() : null;
    let due = rereadDue();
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
        rereadDone();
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
    const reread = () => {
      due = true;
      void refresh();
    };
    const onBack = () => {
      if (backAfterSave()) reread();
    };
    const offDue = onRereadDue(reread);
    void refresh();
    document.addEventListener("visibilitychange", onChange);
    window.addEventListener("popstate", onBack);
    window.addEventListener("online", refresh);
    return () => {
      gone = true;
      clearTimeout(timer);
      offDue();
      document.removeEventListener("visibilitychange", onChange);
      window.removeEventListener("popstate", onBack);
      window.removeEventListener("online", refresh);
    };
  }, [router]);
  return null;
}
