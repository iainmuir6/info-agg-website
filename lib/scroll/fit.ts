// Headline and abstract sizes for /scroll's news cards (Iain, 2026-12-09: "for news show the full abstract too"). The
// whole headline and the whole abstract show, never clamped, so the two shrink together by how much text there is.
// Pure: the card turns the result into a CSS size that scales with the stage (storyFontCss).

/** The reference stage the sizes are worked out for: an iPhone SE (375x667), the smallest the cards must fit. */
export const REF_W = 375;
export const REF_H = 667;
/** Text area on the reference stage in px²: the glass column (~303px wide) by the height left after the chrome, chip,
 *  gaps and padding (~445px), times a fill factor for ragged line ends. */
const REF_AREA = 303 * 445 * 0.72;
/** The same for a phone on its side (667x375, the smallest), where the story card runs nearly the full width with
 *  tighter padding (app/globals.css "Short stage"): a ~531px column by ~155px. */
const SHORT_W = 531;
const SHORT_AREA = SHORT_W * 155 * 0.72;
/** The smallest sizes on a short stage, where the text no longer shrinks with the screen's height. */
const SHORT_BODY_MIN = 11;
const SHORT_HEAD_MIN = 16;
/** Area per character per px² of font size: width share x line height (serif black at leading 1.03; sans at 1.625). */
const HEAD_K = 0.6 * 1.03;
const BODY_K = 0.5 * 1.625;
const BODY_MAX = 16;
const BODY_MIN = 10;
const HEAD_MIN = 14;

/** The headline's largest size on the reference stage, by its length (the steps the cards used before). */
function headMax(len: number): number {
  if (len > 150) return 21;
  if (len > 110) return 24;
  if (len > 70) return 28.5;
  return 32;
}

/** Headline and body px on the reference stage. `reservePx` is height inside the text block taken by other rows (the
 *  market card's ticker chips). Both shrink by one factor until the text fits the area, down to a floor. */
export function storySizes(titleLen: number, bodyLen: number, reservePx = 0): { head: number; body: number } {
  return fit(titleLen, bodyLen, Math.max(REF_AREA - 303 * reservePx, REF_AREA * 0.5), HEAD_MIN, BODY_MIN);
}

/** Headline and body px on a short stage, fixed: they do not scale with it. */
export function storySizesShort(titleLen: number, bodyLen: number, reservePx = 0): { head: number; body: number } {
  return fit(titleLen, bodyLen, Math.max(SHORT_AREA - SHORT_W * reservePx, SHORT_AREA * 0.5), SHORT_HEAD_MIN, SHORT_BODY_MIN);
}

function fit(titleLen: number, bodyLen: number, area: number, headMin: number, bodyMin: number): { head: number; body: number } {
  let head = headMax(titleLen);
  let body = BODY_MAX;
  const need = HEAD_K * titleLen * head * head + BODY_K * bodyLen * body * body;
  if (need > area) {
    const s = Math.sqrt(area / need);
    head = Math.max(headMin, head * s);
    body = Math.max(bodyMin, body * s);
  }
  return { head: Math.round(head * 10) / 10, body: Math.round(body * 10) / 10 };
}

/** A reference-stage size as CSS that grows with the stage by the smaller of its width and height ratios (so the text
 *  still fits on a taller phone and in the desktop window, which is at most 560px wide), capped at `capPx`. */
export function storyFontCss(px: number, capPx: number): string {
  // A length times a plain number only: `px * vw` (a length times a length) is invalid CSS and drops the whole value.
  return `min(${capPx}px, calc(min(100vw, 560px) * ${+(px / REF_W).toFixed(5)}), calc(100dvh * ${+(px / REF_H).toFixed(5)}))`;
}
