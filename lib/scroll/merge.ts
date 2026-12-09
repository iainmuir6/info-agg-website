// Merges the Markets category's two paged news sources (market_news, company_news) into one newest-first stream.
//
// Each source is keyset-paged on its own. A row may be emitted only once every source that still has more rows has
// been read down past it; otherwise a later page from the slower source could hold something newer, and the stream
// would go out of order. So the threshold is the NEWEST of the not-done sources' last-fetched timestamps (each source's
// own rows all sit at or above its own cursor, so including it is harmless): rows at or above it are emitted, the
// rest stay buffered for the next page. Dedupes by url, also against urls already shown (favorite company news).

export type MergeRow = { id: string; url: string; published_at: string };

export type MergeSource<T extends MergeRow> = {
  /** Fetched, not yet emitted, newest first. */
  buffer: T[];
  /** The source has no more pages. */
  done: boolean;
  /** The raw timestamp of the last row fetched from it, or null before any row. */
  cursorTs: string | null;
};

const ms = (ts: string) => Date.parse(ts.includes("T") ? ts : ts.replace(" ", "T"));

export function newestFirst<T extends MergeRow>(a: T, b: T): number {
  return ms(b.published_at) - ms(a.published_at) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
}

export function mergeReady<T extends MergeRow, K extends string>(
  sources: Record<K, MergeSource<T>>,
  shownUrls: ReadonlySet<string>,
): { emit: T[]; sources: Record<K, MergeSource<T>>; shownUrls: Set<string> } {
  const keys = Object.keys(sources) as K[];
  let threshold = -Infinity;
  for (const k of keys) {
    const s = sources[k];
    if (!s.done && s.cursorTs) threshold = Math.max(threshold, ms(s.cursorTs));
  }
  const ready: T[] = [];
  const next = {} as Record<K, MergeSource<T>>;
  for (const k of keys) {
    const s = sources[k];
    const keep: T[] = [];
    for (const row of s.buffer) (ms(row.published_at) >= threshold ? ready : keep).push(row);
    next[k] = { ...s, buffer: keep };
  }
  ready.sort(newestFirst);
  const urls = new Set(shownUrls);
  const emit: T[] = [];
  for (const row of ready) {
    if (urls.has(row.url)) continue;
    urls.add(row.url);
    emit.push(row);
  }
  return { emit, sources: next, shownUrls: urls };
}

/** True while any source can still produce a row. */
export function mergeHasMore<T extends MergeRow>(sources: Record<string, MergeSource<T>>): boolean {
  return Object.values(sources).some((s) => !s.done || s.buffer.length > 0);
}

/** The not-done sources holding the threshold back: the ones worth fetching next. */
export function sourcesToFetch<T extends MergeRow, K extends string>(sources: Record<K, MergeSource<T>>): K[] {
  const open = (Object.keys(sources) as K[]).filter((k) => !sources[k].done);
  if (open.length === 0) return [];
  const oldest = Math.min(...open.map((k) => (sources[k].cursorTs ? ms(sources[k].cursorTs!) : Infinity)));
  // The threshold is the newest cursor, so fetching any source whose cursor is newer than the oldest moves it down.
  // Fetch every open source except those already at the bottom, unless all are level.
  const behind = open.filter((k) => (sources[k].cursorTs ? ms(sources[k].cursorTs!) : Infinity) > oldest);
  return behind.length > 0 ? behind : open;
}
