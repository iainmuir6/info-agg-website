// How long away makes a page worth reading again, shared by the browser (components/refresh-on-return.tsx) and the
// server's caches (lib/windowed-cache.ts): the two only work together while a cache window is no longer than this.

/** Long enough away that the page is worth reading again. */
export const AWAY_MS = 5 * 60_000;

/** The cache window a moment falls in. Two moments at least AWAY_MS apart are never in the same one. */
export const cacheWindow = (now: number) => Math.floor(now / AWAY_MS);
