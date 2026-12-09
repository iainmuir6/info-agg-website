"use client";

import { useEffect } from "react";
import { Chrome, FailedCard, ScrollScreen } from "@/components/scroll/scroll-cards";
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
    <ScrollScreen>
      <Chrome back={<BackButton trail={trailFor("/scroll")} />} />
      <div className="absolute inset-0 overflow-hidden">
        <FailedCard accent="hsl(var(--muted-foreground))" onRetry={reset} />
      </div>
    </ScrollScreen>
  );
}
