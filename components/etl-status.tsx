"use client";

import { useEffect, useState } from "react";
import { etlHealth, type EtlSync } from "@/lib/etl-health";

/** The header's sync dot and age. The age is worked out here, so it keeps counting on an open page. `now` is the
 *  server's clock for the first paint. `phoneAge`: signed out, a phone shows the dot alone; Sign In and Scroll need the
 *  room, or INFO HUB drops. */
export function EtlStatus({ sync, now: serverNow, phoneAge }: { sync: EtlSync; now: number; phoneAge: boolean }) {
  const [now, setNow] = useState(serverNow);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") setNow(Date.now());
    };
    const id = setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  const health = etlHealth(sync, Math.max(now, serverNow));
  // Caps beside a dot: trimmed to cap height so the dot sits on the letters' middle (Iain, 2026-12-09).
  return (
    <div className="flex items-center gap-1.5" title={health.label}>
      <div className="w-1.5 h-1.5 rounded-full animate-pulse-dot" style={{ backgroundColor: health.color }} />
      <span className="hidden sm:inline text-[10px] leading-none [text-box:trim-both_cap_alphabetic] font-mono tracking-wider text-muted-foreground uppercase">
        {health.label}
      </span>
      {phoneAge && health.age && (
        <span className="sm:hidden text-[9px] leading-none [text-box:trim-both_cap_alphabetic] font-mono tracking-wider text-muted-foreground uppercase tabular-nums">
          {health.age}
        </span>
      )}
    </div>
  );
}
