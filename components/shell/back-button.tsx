// The phone Back, after iOS 26: a round glass button where the logo sits; tap goes up a page, hold grows its glass into
// the way up. Ported from app-stack reference-app/components/shell/back-button.tsx, on CSS transitions instead of `motion`
// (app/back-menu.css).
"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Crumb } from "@/lib/nav";
import { cn } from "@/lib/utils";

/** How long a press must last before it opens the menu instead of going back (iOS uses about half a second). */
const HOLD_MS = 450;
/** A finger that moves further than this is scrolling, not holding. */
const SLOP = 10;
/** The button's glass circle (`size-11`), the shape the menu grows from and shrinks back into. */
const DOT = 44;
/** The menu's room from the screen's edges. */
const EDGE = 16;
/** The grow and shrink's length; app/back-menu.css runs the same. */
const GROW_MS = 300;

/** in: mounted at the circle, about to grow. open: grown. out: shrinking back into the circle. */
type Phase = "in" | "open" | "out";

const stillMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The way back on a page below Home's sections, on phones (MastheadMark puts it where the logo sits).
 *
 * - Tap or click: the parent page (`trail[0]`), as a real link. Enter and Space do the same.
 * - Hold (450ms), right-click, or ArrowDown: the button's own glass grows into a menu of every page above, nearest first
 *   (`trailFor`). Closing runs it back into the circle, and only then does the button show again. A new page closes it.
 */
export function BackButton({ trail, className }: { trail: Crumb[]; className?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [phase, setPhase] = useState<Phase | null>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const link = useRef<HTMLAnchorElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  /** A hold just opened the menu: the click that ends the press must not also go back. */
  const held = useRef(false);
  const back = trail[0];
  const open = phase === "in" || phase === "open";

  // The menu's rows mount only while it is open, so viewport prefetch never sees them: prefetch the way up once.
  const hrefs = trail.map((c) => c.href).join("|");
  useEffect(() => {
    hrefs.split("|").forEach((h) => router.prefetch(h));
  }, [hrefs, router]);

  // A new page closes the menu (a row was followed, or the browser went back).
  const [seen, setSeen] = useState(pathname);
  if (seen !== pathname) {
    setSeen(pathname);
    if (phase) setPhase(null);
  }
  useEffect(() => {
    held.current = false;
  }, [pathname]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const cancel = () => {
    window.clearTimeout(timer.current);
    start.current = null;
  };

  const openMenu = () => {
    const el = link.current;
    if (!el || open) return;
    // The centre, not the corner: `active:scale-95` shrinks the button while the finger is still down.
    const r = el.getBoundingClientRect();
    setAt({ x: r.left + r.width / 2 - DOT / 2, y: r.top + r.height / 2 - DOT / 2 });
    setPhase("in");
  };

  const close = (refocus: boolean) => {
    // A right-click leaves no click behind to clear this, so the next tap would be swallowed.
    held.current = false;
    setPhase(stillMotion() ? null : "out");
    if (refocus) link.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <Link
        ref={link}
        href={back.href}
        aria-label={`Back to ${back.label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        draggable={false}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          held.current = false;
          start.current = { x: e.clientX, y: e.clientY };
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => {
            held.current = true;
            start.current = null;
            navigator.vibrate?.(8);
            openMenu();
          }, HOLD_MS);
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > SLOP) cancel();
        }}
        onPointerUp={cancel}
        onPointerCancel={cancel}
        onPointerLeave={cancel}
        onClick={(e) => {
          if (!held.current && !phase) return;
          e.preventDefault();
          held.current = false;
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          cancel();
          held.current = true;
          openMenu();
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            openMenu();
          } else if (e.key === " ") {
            // A link takes Enter on its own; Space goes back too.
            e.preventDefault();
            e.currentTarget.click();
          }
        }}
        className={cn(
          "back-glass grid size-11 shrink-0 select-none place-items-center rounded-full text-foreground transition-transform duration-150 [-webkit-touch-callout:none] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:active:scale-100",
          phase && "opacity-0",
          className,
        )}
      >
        <ChevronLeft aria-hidden className="size-6 -translate-x-px" strokeWidth={2.25} />
      </Link>
      {at &&
        phase &&
        createPortal(
          <BackMenu
            at={at}
            trail={trail}
            label={back.label}
            phase={phase}
            onGrown={() => setPhase((p) => (p === "in" ? "open" : p))}
            onShrunk={() => setPhase((p) => (p === "out" ? null : p))}
            onClose={close}
          />,
          document.body,
        )}
    </>
  );
}

/**
 * The hold menu: the Back's glass grown into a list. One glass element transitions its width and height from the
 * button's 44px circle (anchored at that circle's top-left) to the rows' own size, clamped 16px inside the screen, with no
 * overshoot. The rows sit at their final width from the first frame and are uncovered as it grows, as on iOS; the
 * chevron fades out as they fade in, and back as it closes. A clear layer under it takes the outside tap, so nothing
 * under the menu fires. Reduce Motion: it appears and goes at once (app/back-menu.css).
 */
function BackMenu({
  at,
  trail,
  label,
  phase,
  onGrown,
  onShrunk,
  onClose,
}: {
  at: { x: number; y: number };
  trail: Crumb[];
  label: string;
  phase: Phase;
  onGrown: () => void;
  onShrunk: () => void;
  onClose: (refocus: boolean) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const glass = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  /** A press began inside the menu. The release of the hold that opened it is not a pick. */
  const pressed = useRef(false);
  const grown = phase === "open" || (phase === "in" && size !== null);

  // Measure the rows, let the circle paint once, then grow to them.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const next = { w: el.offsetWidth, h: el.offsetHeight };
    void glass.current?.offsetWidth; // commit the 44px start so the change transitions
    const raf = requestAnimationFrame(() => setSize(next));
    el.querySelector<HTMLElement>("[role=menuitem]")?.focus({ preventScroll: true });
    return () => cancelAnimationFrame(raf);
  }, []);

  // The transition's end moves the phase on; a timer backs it up in case transitionend never fires (Reduce Motion, a
  // hidden tab).
  useEffect(() => {
    if (phase === "in" && size) {
      const t = window.setTimeout(onGrown, stillMotion() ? 0 : GROW_MS + 50);
      return () => window.clearTimeout(t);
    }
    if (phase === "out") {
      const t = window.setTimeout(onShrunk, stillMotion() ? 0 : GROW_MS + 50);
      return () => window.clearTimeout(t);
    }
  }, [phase, size, onGrown, onShrunk]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const all = Array.from(list.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []);
    const i = all.indexOf(document.activeElement as HTMLElement);
    const to = (n: number) => {
      e.preventDefault();
      all[(n + all.length) % all.length]?.focus();
    };
    if (e.key === "ArrowDown") to(i + 1);
    else if (e.key === "ArrowUp") to(i - 1);
    else if (e.key === "Home") to(0);
    else if (e.key === "End") to(all.length - 1);
    else if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      onClose(true);
    }
  };

  const closing = phase === "out";
  const box = grown && !closing && size ? { width: size.w, height: size.h } : { width: DOT, height: DOT };

  return (
    <>
      <div
        aria-hidden
        className={cn("fixed inset-0 z-[60]", closing && "pointer-events-none")}
        onPointerDown={(e) => {
          e.preventDefault();
          onClose(true);
        }}
        onContextMenu={(e) => e.preventDefault()}
      />
      <div
        ref={glass}
        data-back-menu=""
        data-open={grown && !closing ? "" : undefined}
        className={cn(
          "back-glass back-glass-menu back-menu fixed z-[60] overflow-hidden rounded-[22px] text-foreground",
          closing && "pointer-events-none",
        )}
        style={{ left: at.x, top: at.y, ...box }}
        onTransitionEnd={(e) => {
          if (e.target !== e.currentTarget || e.propertyName !== "width") return;
          if (phase === "in") onGrown();
          else if (phase === "out") onShrunk();
        }}
      >
        <span aria-hidden className="back-menu-body pointer-events-none absolute inset-0" />
        {/* The button's chevron, where it was, fading as the rows arrive and back as the menu closes. */}
        <span aria-hidden className="back-menu-chevron pointer-events-none absolute left-0 top-0 grid size-11 place-items-center">
          <ChevronLeft className="size-6 -translate-x-px" strokeWidth={2.25} />
        </span>
        <div
          ref={list}
          role="menu"
          aria-label={`Back from ${label}`}
          onKeyDown={onKeyDown}
          onPointerDown={() => (pressed.current = true)}
          className="back-menu-list absolute left-0 top-0 w-max min-w-56 overflow-y-auto overscroll-contain p-1.5"
          style={{ maxWidth: `calc(100vw - ${at.x + EDGE}px)`, maxHeight: `calc(100dvh - ${at.y + EDGE}px)` }}
        >
          {trail.map((c) => (
            <Link
              key={c.href}
              href={c.href}
              role="menuitem"
              tabIndex={-1}
              draggable={false}
              onClick={(e) => {
                // A mouse or touch click counts only if its press began in the menu (`detail` 0 is the keyboard).
                if (e.detail > 0 && !pressed.current) {
                  e.preventDefault();
                  return;
                }
                onClose(false);
              }}
              className="flex min-h-11 select-none items-center whitespace-nowrap rounded-2xl px-4 text-[0.9375rem] font-medium outline-none transition-colors duration-150 hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.08] active:bg-foreground/[0.1] [-webkit-touch-callout:none]"
            >
              <span className="min-w-0 truncate">{c.label}</span>
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}
