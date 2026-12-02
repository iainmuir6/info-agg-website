"use client";

import { useEffect } from "react";

/**
 * Publishes the fixed site header's height (--site-header-h) and its masthead row's (--site-masthead-h) on <html>: the
 * page pads under the header, and a phone slides the masthead away by its own height while scrolling down. A ResizeObserver,
 * not a scroll listener: the header's height changes only with its own content (the date line, a wrap), never on scroll.
 */
export function HeaderHeight() {
  useEffect(() => {
    const el = document.querySelector<HTMLElement>("[data-site-header]");
    if (!el) return;
    const root = document.documentElement;
    const mast = el.querySelector<HTMLElement>("[data-masthead]");
    const ro = new ResizeObserver(() => {
      root.style.setProperty("--site-header-h", `${el.offsetHeight}px`);
      if (mast) root.style.setProperty("--site-masthead-h", `${mast.offsetHeight}px`);
    });
    ro.observe(el);
    if (mast) ro.observe(mast);
    return () => ro.disconnect();
  }, []);
  return null;
}
