"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { ASSISTANT_ORIGIN } from "@/lib/assistant-frame";

/** Inside Assistant, tells it the page is up: on load and on each route change. Silent anywhere else. */
export function AssistantReady({ color }: { color: string }) {
  const pathname = usePathname();

  useEffect(() => {
    if (!document.documentElement.hasAttribute("data-in-assistant")) return;
    window.parent.postMessage({ type: "app-ready", color, path: pathname }, ASSISTANT_ORIGIN);
  }, [pathname, color]);

  return null;
}
