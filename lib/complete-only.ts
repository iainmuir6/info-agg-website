// A cache that keeps only whole answers, for a read that can fail part way (Spotify's covers and episodes). Wrap it as
// orPartial(unstable_cache(completeOnly(read, ms), …)): a failed or partial answer is thrown, so the cache never stores
// it and goes on serving its last good copy; with no such copy, the caller gets the part that did load.

export type Answer<T> = { value: T; complete: boolean };

/** Carries what did load past the cache. */
export class PartialAnswer<T> extends Error {
  constructor(readonly value: T) {
    super("only part of the answer loaded");
  }
}

/** `read`, throwing PartialAnswer unless the answer is complete. An incomplete one stands for `retryMs`, so the requests
 *  that come meanwhile are not each another try; requests that come during a read share it. */
export function completeOnly<Args extends unknown[], T>(
  read: (...args: Args) => Promise<Answer<T>>,
  retryMs: number,
  now: () => number = Date.now,
): (...args: Args) => Promise<T> {
  const held = new Map<string, { answer: Promise<Answer<T>>; until: number }>();
  return async (...args) => {
    const key = JSON.stringify(args);
    let entry = held.get(key);
    if (!entry || now() >= entry.until) {
      for (const [k, e] of held) if (now() >= e.until) held.delete(k);
      entry = { answer: read(...args), until: now() + retryMs };
      held.set(key, entry);
    }
    const { value, complete } = await entry.answer;
    if (!complete) throw new PartialAnswer(value);
    if (held.get(key) === entry) held.delete(key);
    return value;
  };
}

/** The caller's side: a partial answer is handed over as it is. */
export function orPartial<Args extends unknown[], T>(cached: (...args: Args) => Promise<T>): (...args: Args) => Promise<T> {
  return async (...args) => {
    try {
      return await cached(...args);
    } catch (e) {
      if (e instanceof PartialAnswer) return e.value as T;
      throw e;
    }
  };
}
