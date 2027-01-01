import "server-only";
import { unstable_cache } from "next/cache";
import { cacheWindow } from "@/lib/away";

/**
 * `unstable_cache` that cannot answer with a copy from hours ago. On its own it serves the stale copy first, however
 * old, and refreshes behind it, so the first visit after a quiet spell gets the last visitor's data. Here the entry also
 * belongs to its cache window (lib/away.ts): inside one it is served as usual, and the first reader of a new one waits
 * for a fresh copy.
 */
export function windowedCache<Args extends unknown[], T>(
  read: (...args: Args) => Promise<T>,
  key: string[],
  options: { revalidate: number; tags: string[] },
): (...args: Args) => Promise<T> {
  const cached = unstable_cache((_window: number, ...args: Args) => read(...args), key, options);
  return (...args) => cached(cacheWindow(Date.now()), ...args);
}
