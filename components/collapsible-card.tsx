"use client";

import { useState } from "react";
import Link from "next/link";
import { accentText } from "@/lib/contrast";

interface CollapsibleCardProps {
  label: string;
  accent: string;
  /** Omit for cards with no deeper page of their own — the AI briefings
   *  summarise every domain, so there is no page for the label to open, and a
   *  link to "/" would just reload the dashboard the card is already on. */
  href?: string;
  count?: number;
  /** Retained for call-site compatibility; the header shows only the count. */
  summary?: string;
  children: React.ReactNode;
  className?: string;
  defaultOpen?: boolean;
  /** Optional icon rendered between the accent bar and the label text */
  icon?: React.ReactNode;
  /** Optional element rendered in the header row, before the fold button
   *  (e.g. a single source pill covering every item in the card). */
  headerExtra?: React.ReactNode;
  /**
   * Retained for call-site compatibility; cards no longer scroll internally —
   * content determines height, so callers cap their item counts instead.
   */
  contentHeight?: "full" | "half";
}

export function CollapsibleCard({
  label,
  accent,
  href,
  count,
  children,
  className,
  defaultOpen = true,
  icon,
  headerExtra,
}: CollapsibleCardProps) {
  const [open, setOpen] = useState(defaultOpen);

  const labelParts = (
    <>
      <div className="w-1 h-3 shrink-0" style={{ backgroundColor: accent }} />
      {icon && (
        <span className="shrink-0" style={{ color: accent }}>
          {icon}
        </span>
      )}
      <span className="text-[9px] font-mono tracking-wider uppercase font-bold truncate" style={{ color: accentText(accent) }}>
        {label}
      </span>
      {count != null && <span className="text-[9px] font-mono text-muted-foreground shrink-0 ml-1">{count}</span>}
    </>
  );
  const foldGlyph = (
    <span aria-hidden className="text-[9px] font-mono text-muted-foreground shrink-0 ml-1 group-hover:text-foreground transition-colors">
      {open ? "▲" : "▼"}
    </span>
  );

  return (
    <div className={`border border-border bg-card${className ? ` ${className}` : ""}`}>
      {/* Header — always visible. With a page of its own (`href`), the label is that page's link, washing on hover, and
          the fold is a small button of its own at the right end (Iain, 2026-12-02: the thing is the link, never an
          "All →" beside it). Without one, the whole label folds the card. */}
      <div className="flex items-center justify-between px-2.5 py-2 border-b border-border">
        {href ? (
          <Link
            href={href}
            className="relative flex items-center gap-1.5 min-w-0 flex-1 text-left rounded-sm -mx-1 px-1 -my-1 py-1 transition-colors hover:bg-foreground/[0.04] active:bg-foreground/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {labelParts}
          </Link>
        ) : (
          <button
            onClick={() => setOpen((v) => !v)}
            className="flex items-center gap-1.5 min-w-0 flex-1 text-left group"
            aria-label={open ? `Collapse ${label}` : `Expand ${label}`}
            aria-expanded={open}
          >
            {labelParts}
            {foldGlyph}
          </button>
        )}
        {headerExtra && <span className="shrink-0 ml-2">{headerExtra}</span>}
        {href && (
          <button
            onClick={() => setOpen((v) => !v)}
            aria-label={open ? `Collapse ${label}` : `Expand ${label}`}
            aria-expanded={open}
            // 44px to a thumb without growing the row.
            className="group relative shrink-0 ml-2 flex items-center before:absolute before:-inset-x-3 before:-inset-y-3.5 before:content-[''] sm:before:hidden"
          >
            {foldGlyph}
          </button>
        )}
      </div>

      {/*
        CSS grid-template-rows collapse animation (250ms).
        Inner div needs min-h-0 + overflow-hidden to fully collapse.
        Content wrapper height is driven by contentHeight prop.
      */}
      <div
        className="grid transition-[grid-template-rows] duration-[250ms] ease-[ease] motion-reduce:transition-none"
        style={{ gridTemplateRows: open ? "1fr" : "0fr" }}
      >
        <div className="min-h-0 overflow-hidden" inert={!open}>
          {children}
        </div>
      </div>
    </div>
  );
}
