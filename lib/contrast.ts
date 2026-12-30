/** Relative luminance (WCAG) of an sRGB color given as 0-255 channels. */
function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: number[], b: number[]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export const hexToRgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** `alpha` of `over` on top of an opaque `under`. */
export const blend = (over: number[], under: number[], alpha: number): number[] =>
  over.map((v, i) => v * alpha + under[i] * (1 - alpha));

/** The dark theme's card with a row's hover wash on it (app/globals.css): the lightest surface a label sits on. */
export const DARK_SURFACE = [26, 26, 26];

/** A brand color as text on the dark theme's cards, sitting on its own tint (`rgba(r,g,b,a)`): the same hue, mixed
 *  toward white only until it reaches normal text contrast (4.5:1). A color that already does comes back unchanged. */
export function readableOnDark(hex: string, tint: string): string {
  const base = hexToRgb(hex);
  const [r, g, b, a] = (tint.match(/[\d.]+/g) ?? []).map(Number);
  const surface = blend([r, g, b], DARK_SURFACE, a);
  for (let white = 0; white <= 1; white += 0.02) {
    const mixed = blend([255, 255, 255], base, white).map(Math.round);
    if (contrastRatio(mixed, surface) >= 4.5) return `#${mixed.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  }
  return "#ffffff";
}
