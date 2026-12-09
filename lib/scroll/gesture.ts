// The swipe maths for /scroll, kept pure so the thresholds are tested rather than tuned by feel each time.
import type { Dir } from "@/lib/scroll/deck";

export type Axis = "x" | "y";

/** A finger must travel this far before the swipe picks an axis. */
export const SLOP = 8;
/** One axis must lead the other by this factor to win; a diagonal stays undecided. */
export const AXIS_RATIO = 1.2;
/** Commit past this share of the stage. */
export const DISTANCE_COMMIT = 0.2;
/** Or on a flick faster than this (px/ms) … */
export const VELOCITY_COMMIT = 0.45;
/** … that has still travelled this far, so a twitch never commits. */
export const FLICK_MIN = 24;
/** Drag toward a missing neighbour moves the card this much per pixel. */
export const RESISTANCE = 0.35;

export function lockAxis(dx: number, dy: number): Axis | null {
  if (Math.hypot(dx, dy) <= SLOP) return null;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax > ay * AXIS_RATIO) return "x";
  if (ay > ax * AXIS_RATIO) return "y";
  return null;
}

/** The direction a drag of `d` px along `axis` would move the deck. The content follows the finger, so a finger moving
 *  up brings the next card ("down"), and a finger moving left brings the next category ("right"). */
export function dirFor(axis: Axis, d: number): Dir {
  if (axis === "y") return d < 0 ? "down" : "up";
  return d < 0 ? "right" : "left";
}

export function resolveSwipe({
  axis,
  d,
  v,
  size,
  canGo,
}: {
  axis: Axis | null;
  /** Displacement along the axis, px (signed, finger movement). */
  d: number;
  /** Release velocity along the axis, px/ms (signed). */
  v: number;
  /** The stage's size along the axis. */
  size: number;
  /** Whether a neighbour exists in a direction. */
  canGo: (dir: Dir) => boolean;
}): Dir | null {
  if (!axis || d === 0 || size <= 0) return null;
  const dir = dirFor(axis, d);
  if (!canGo(dir)) return null;
  const far = Math.abs(d) > DISTANCE_COMMIT * size;
  // A flick counts only when it is moving the same way it travelled.
  const flick = Math.abs(v) > VELOCITY_COMMIT && Math.sign(v) === Math.sign(d) && Math.abs(d) > FLICK_MIN;
  return far || flick ? dir : null;
}

/** How long the rest of a committed slide takes: shorter the less there is left, within 160–300ms. */
export function settleMs(remaining: number, size: number): number {
  if (size <= 0) return 160;
  return Math.round(Math.min(300, Math.max(160, (300 * Math.abs(remaining)) / size)));
}

/** Velocity over the recent pointer samples (the last ~100ms), px/ms along an axis. */
/** How far back the release velocity looks. */
export const VELOCITY_WINDOW_MS = 100;

/** The samples the release velocity is read from: the moves plus the lift itself, trimmed to the last
 *  VELOCITY_WINDOW_MS. A finger that stopped before lifting leaves only the lift, so the velocity is 0, not the last
 *  fast pair from before the pause. */
export function releaseSamples<S extends { t: number }>(samples: S[], up: S): S[] {
  return [...samples, up].filter((s) => up.t - s.t <= VELOCITY_WINDOW_MS);
}

export function velocity(samples: { x: number; y: number; t: number }[], axis: Axis): number {
  if (samples.length < 2) return 0;
  const a = samples[0];
  const b = samples[samples.length - 1];
  const dt = b.t - a.t;
  if (dt <= 0) return 0;
  return ((axis === "x" ? b.x - a.x : b.y - a.y) / dt);
}
