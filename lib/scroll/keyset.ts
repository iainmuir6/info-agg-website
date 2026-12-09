// Keyset (seek) paging filters for PostgREST's `.or()`. Offset paging duplicates or skips rows when new ones land at
// the top mid-session; a keyset never does. Timestamps go in double quotes because they contain "+" and ":", and are
// passed through exactly as the database returned them: re-serialising through Date drops the microseconds and breaks
// the equality tie-break. The `id` tie-break is required: many NYT stories share one dateline-midnight timestamp.
import type { Cursor } from "@/lib/scroll/types";

type Bound = NonNullable<Cursor>;

const quote = (v: string) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** Rows after `c` in a (col DESC, id DESC) order. */
export function olderThan(col: string, c: Bound): string {
  return `${col}.lt.${quote(c.ts)},and(${col}.eq.${quote(c.ts)},id.lt.${c.id})`;
}

/** Rows after `c` in a (col ASC, id ASC) order. */
export function newerThan(col: string, c: Bound): string {
  return `${col}.gt.${quote(c.ts)},and(${col}.eq.${quote(c.ts)},id.gt.${c.id})`;
}

/** The cursor for a page: its last row's raw timestamp and id, or null for an empty page. */
export function cursorOf<T extends { id: string }>(rows: T[], col: keyof T): Cursor {
  const last = rows[rows.length - 1];
  if (!last) return null;
  const ts = last[col];
  return typeof ts === "string" ? { ts, id: last.id } : null;
}
