"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * The phone's scroll states (Iain, 2026-12-02; app-stack pinned-chrome.md "Phone Scroll States"):
 *   1  at the very top    "up"    the masthead as drawn
 *   2  scrolling down     "down"  the frosted strip on; the masthead row (mark, date, tools) slides away, NYT-style,
 *                                 leaving the five sections pinned at the top
 *   3  scrolling up       "up"    every tool back
 * The strip follows the scroll position in CSS (app/globals.css, "Scroll chrome"), not this.
 *
 * Sets <html data-scroll-dir="up|down"> below sm, and nothing else: the one scroll listener the pinned-chrome rule
 * allows, because it never moves anything in step with the scroll. Rubber-band overscroll is clamped away, so the bounce
 * at the bottom never reads as a scroll up.
 */
const DOWN = 4;
const UP = 6;
const PHONE = "(max-width: 639.98px)";

function set(dir: "up" | "down") {
  const root = document.documentElement;
  if (root.dataset.scrollDir !== dir) root.dataset.scrollDir = dir;
}

export function ScrollChrome() {
  const path = usePathname();
  // A new page starts with its tools showing.
  useEffect(() => set("up"), [path]);

  useEffect(() => {
    const root = document.documentElement;
    const phone = window.matchMedia(PHONE);
    let lastY = Math.max(0, window.scrollY);
    let run = 0;
    let frame = 0;
    const tick = () => {
      frame = 0;
      const max = Math.max(0, root.scrollHeight - window.innerHeight);
      const y = Math.min(Math.max(window.scrollY, 0), max);
      const dy = y - lastY;
      lastY = y;
      if (!phone.matches || y <= 0) {
        run = 0;
        return set("up");
      }
      if (!dy) return;
      run = Math.sign(dy) === Math.sign(run) ? run + dy : dy;
      if (run > DOWN) set("down");
      else if (run < -UP) set("up");
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };
    // Keyboard focus moving into a faded tool brings the tools back.
    const onFocus = (e: FocusEvent) => {
      if (e.target instanceof Element && e.target.closest("[data-site-header]")) set("up");
    };
    tick();
    window.addEventListener("scroll", onScroll, { passive: true });
    phone.addEventListener("change", onScroll);
    document.addEventListener("focusin", onFocus);
    return () => {
      window.removeEventListener("scroll", onScroll);
      phone.removeEventListener("change", onScroll);
      document.removeEventListener("focusin", onFocus);
      if (frame) cancelAnimationFrame(frame);
      delete root.dataset.scrollDir;
    };
  }, []);
  return null;
}
