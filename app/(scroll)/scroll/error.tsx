"use client";

import { useEffect } from "react";
import { Frame, ScrollScreen, SHELL } from "@/components/scroll/scroll-cards";
import { BackButton } from "@/components/shell/back-button";
import { trailFor } from "@/lib/nav";
import "../../back-menu.css";

/** /scroll's error boundary, in the deck's own frame: Back out, or Retry. (public)'s error page sits inside a masthead
 *  /scroll does not have, so it would leave a full-screen dead end. */
export default function ScrollError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[scroll] page error:", error);
  }, [error]);

  return (
    <ScrollScreen className="text-foreground">
      <header className="shrink-0 border-b border-border">
        <div className="flex items-center px-4 sm:px-6 py-3">
          <BackButton trail={trailFor("/scroll")} />
        </div>
      </header>
      <div className="relative flex-1 min-h-0 overflow-hidden">
        <Frame>
          <div className={SHELL}>
            <div className="rule-double shrink-0" />
            <div className="flex-1 flex flex-col items-center justify-center gap-4 px-6 py-10 text-center">
              <p className="text-2xl font-black tracking-tight" style={{ fontFamily: "Georgia, serif" }}>
                Failed To Load
              </p>
              <button
                type="button"
                onClick={reset}
                className="min-h-11 text-[10px] font-mono tracking-widest uppercase border border-border px-4 py-2 hover:border-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Retry
              </button>
            </div>
          </div>
        </Frame>
      </div>
    </ScrollScreen>
  );
}
