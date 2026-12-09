"use client";

// /scroll's gesture: pointer events on the stage drive two tracks by writing their transforms directly (no React state
// per frame), then hand the committed direction to the deck. The maths lives in lib/scroll/gesture.ts.
//
// - A press does not capture: capturing on pointerdown would swallow the card link's click. Capture comes only once the
//   drag has locked an axis, and a drag then cancels the click that follows it.
// - A commit slides the track the rest of the way on an ease-out with no overshoot; on transitionend (backed by a timer,
//   as back-button.tsx does) the deck steps, and `reset()` puts the tracks back to 0 in the same commit, so the new
//   current card is never painted out of place.
// - Reduce Motion: the track never follows the finger; a swipe past the threshold swaps at once and the deck fades the
//   new card in.
import { useCallback, useEffect, useRef } from "react";
import type { Dir } from "@/lib/scroll/deck";
import { dirFor, lockAxis, releaseSamples, RESISTANCE, resolveSwipe, settleMs, velocity, type Axis } from "@/lib/scroll/gesture";

const EASE = "cubic-bezier(0.25, 1, 0.5, 1)";
/** How long a press may last, and how far it may move, and still be a tap. */
const TAP_MS = 500;
const TAP_SLOP = 8;

type Sample = { x: number; y: number; t: number };

export function useSwipe({
  stage,
  vTrack,
  hTrack,
  canGo,
  onSettle,
  reduceMotion,
}: {
  stage: React.RefObject<HTMLDivElement | null>;
  vTrack: React.RefObject<HTMLDivElement | null>;
  hTrack: React.RefObject<HTMLDivElement | null>;
  /** Whether a swipe that way has a card to bring in (read at event time). */
  canGo: (dir: Dir) => boolean;
  /** The slide finished: step the deck. */
  onSettle: (dir: Dir) => void;
  reduceMotion: React.RefObject<boolean>;
}) {
  const drag = useRef<{
    id: number;
    x0: number;
    y0: number;
    t0: number;
    axis: Axis | null;
    d: number;
    samples: Sample[];
    captured: boolean;
  } | null>(null);
  /** The last press became a drag: the click it ends with must not open the card. */
  const dragged = useRef(false);
  const busy = useRef(false);
  const pending = useRef<Dir | null>(null);
  const raf = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  /** Detaches the slide in flight (its transitionend listener and fallback timer), so it can never settle late. */
  const inFlight = useRef<(() => void) | null>(null);
  const canGoRef = useRef(canGo);
  const settleRef = useRef(onSettle);
  useEffect(() => {
    canGoRef.current = canGo;
    settleRef.current = onSettle;
  });

  const trackFor = (axis: Axis) => (axis === "y" ? vTrack.current : hTrack.current);
  const sizeFor = (axis: Axis) => {
    const el = stage.current;
    return el ? (axis === "y" ? el.clientHeight : el.clientWidth) : 0;
  };
  const write = (axis: Axis, d: number) => {
    const t = trackFor(axis);
    if (t) t.style.transform = axis === "y" ? `translate3d(0, ${d}px, 0)` : `translate3d(${d}px, 0, 0)`;
  };

  /** Back to rest with no transition: called by the deck in the layout effect of the step it just made. A slide still
   *  in flight (the deck moved some other way, a category tab mid-slide) is dropped with any step queued behind it. */
  const reset = useCallback(() => {
    if (inFlight.current) {
      inFlight.current();
      inFlight.current = null;
      pending.current = null;
    }
    for (const t of [vTrack.current, hTrack.current]) {
      if (!t) continue;
      t.style.transition = "none";
      t.style.transform = "";
      t.style.willChange = "";
    }
    busy.current = false;
  }, [vTrack, hTrack]);

  const finish = useCallback((dir: Dir) => {
    window.clearTimeout(timer.current);
    settleRef.current(dir);
  }, []);

  /** Slide the rest of the way to `dir` from offset `from` (px along its axis), then settle. */
  const slide = useCallback(
    (dir: Dir, from = 0) => {
      if (busy.current) {
        pending.current = dir;
        return;
      }
      if (!canGoRef.current(dir)) return;
      busy.current = true;
      if (reduceMotion.current) {
        finish(dir);
        return;
      }
      const axis: Axis = dir === "up" || dir === "down" ? "y" : "x";
      const size = sizeFor(axis);
      const to = dir === "down" || dir === "right" ? -size : size;
      const ms = settleMs(to - from, size);
      const t = trackFor(axis);
      if (!t || size === 0) {
        finish(dir);
        return;
      }
      t.style.willChange = "transform";
      if (from === 0) {
        t.style.transition = "none";
        write(axis, 0);
        void t.offsetHeight; // commit the start so the change transitions
      }
      t.style.transition = `transform ${ms}ms ${EASE}`;
      write(axis, to);
      const detach = () => {
        t.removeEventListener("transitionend", onEnd);
        window.clearTimeout(timer.current);
      };
      const end = () => {
        if (inFlight.current !== detach) return;
        inFlight.current = null;
        detach();
        finish(dir);
      };
      const onEnd = (e: TransitionEvent) => {
        if (e.target === t && e.propertyName === "transform") end();
      };
      t.addEventListener("transitionend", onEnd);
      timer.current = window.setTimeout(end, ms + 50);
      inFlight.current = detach;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [finish, reduceMotion],
  );

  /** Run the one queued step, if any (the deck calls this after `reset`). */
  const flush = useCallback(() => {
    const next = pending.current;
    pending.current = null;
    if (next) slide(next);
  }, [slide]);

  const snapBack = (axis: Axis, d: number) => {
    const t = trackFor(axis);
    if (!t) return;
    const ms = settleMs(d, sizeFor(axis));
    t.style.transition = `transform ${ms}ms ${EASE}`;
    write(axis, 0);
    window.setTimeout(() => {
      if (!busy.current && t) {
        t.style.transition = "none";
        t.style.willChange = "";
      }
    }, ms + 50);
  };

  const end = (e: React.PointerEvent, cancelled: boolean) => {
    const s = drag.current;
    if (!s || s.id !== e.pointerId) return;
    drag.current = null;
    cancelAnimationFrame(raf.current);
    if (!s.axis) return;
    if (cancelled || reduceMotion.current) {
      if (!reduceMotion.current) snapBack(s.axis, s.d);
      if (cancelled) return;
    }
    const size = sizeFor(s.axis);
    const v = velocity(releaseSamples(s.samples, { x: e.clientX, y: e.clientY, t: e.timeStamp }), s.axis);
    const dir = resolveSwipe({ axis: s.axis, d: s.d, v, size, canGo: (x) => canGoRef.current(x) });
    if (!dir) {
      if (!reduceMotion.current) snapBack(s.axis, s.d);
      return;
    }
    if (reduceMotion.current) slide(dir);
    else slide(dir, s.d);
  };

  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if (!e.isPrimary || e.button !== 0 || busy.current) return;
      dragged.current = false;
      drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, axis: null, d: 0, samples: [], captured: false };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = drag.current;
      if (!s || s.id !== e.pointerId) return;
      const dx = e.clientX - s.x0;
      const dy = e.clientY - s.y0;
      s.samples.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
      while (s.samples.length > 2 && e.timeStamp - s.samples[0].t > 100) s.samples.shift();
      if (!s.axis) {
        s.axis = lockAxis(dx, dy);
        if (!s.axis) return;
        dragged.current = true;
        try {
          stage.current?.setPointerCapture(e.pointerId);
          s.captured = true;
        } catch {
          // The pointer is already gone; pointerup/cancel will follow.
        }
      }
      const raw = s.axis === "x" ? dx : dy;
      const d = canGoRef.current(dirFor(s.axis, raw)) ? raw : raw * RESISTANCE;
      s.d = d;
      if (reduceMotion.current) return;
      const axis = s.axis;
      cancelAnimationFrame(raf.current);
      raf.current = requestAnimationFrame(() => {
        const t = trackFor(axis);
        if (!t) return;
        t.style.transition = "none";
        t.style.willChange = "transform";
        write(axis, d);
      });
    },
    onPointerUp: (e: React.PointerEvent) => {
      const s = drag.current;
      if (s && s.id === e.pointerId && !s.axis) {
        drag.current = null;
        // A tap lets the card link's own click fire; a press that moved or lingered but never locked an axis (a near
        // diagonal) is not a tap, so the click it ends with is swallowed.
        if (e.timeStamp - s.t0 >= TAP_MS || Math.hypot(e.clientX - s.x0, e.clientY - s.y0) >= TAP_SLOP) dragged.current = true;
        return;
      }
      end(e, false);
    },
    onPointerCancel: (e: React.PointerEvent) => end(e, true),
    // Only an end when the stage itself held the capture (the glass-tab-bar rule: iOS fires lostpointercapture on
    // elements that never held it, and treating those as ends drops every drag).
    onLostPointerCapture: (e: React.PointerEvent) => {
      if (e.target !== stage.current || !drag.current?.captured) return;
      end(e, true);
    },
    /** A drag never opens the card it started on. */
    onClickCapture: (e: React.MouseEvent) => {
      if (!dragged.current) return;
      dragged.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
    /** No HTML5 drag of a link or image out of the deck on desktop. */
    onDragStart: (e: React.DragEvent) => e.preventDefault(),
  };

  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current);
      inFlight.current?.();
    },
    [],
  );

  return { handlers, slide, reset, flush, busy };
}
