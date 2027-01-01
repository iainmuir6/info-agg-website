// Tells a page read from before a save from one after it, with no clock: the browser counts its accepted saves in a
// cookie, every page read carries the cookie as it was when the read began, and the page hands that count back beside
// its data. A count below the latest save's means the data may be from before it.

export const SAVES_COOKIE = "info-agg-saves";

export const parseSaves = (value: string | undefined): number => Math.max(0, Number.parseInt(value ?? "", 10) || 0);

const current = () =>
  parseSaves(
    document.cookie
      .split("; ")
      .find((c) => c.startsWith(`${SAVES_COOKIE}=`))
      ?.slice(SAVES_COOKIE.length + 1),
  );

/** Counts an accepted save and returns its number, read back so that a browser refusing the cookie ignores nothing. */
export function countSave(): number {
  document.cookie = `${SAVES_COOKIE}=${current() + 1}; path=/; samesite=lax`;
  return current();
}
