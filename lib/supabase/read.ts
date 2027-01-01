/** A read's rows, or a thrown error when the read failed, so a failure can never pass for "no rows". */
export function rowsOf<T>(what: string, res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(`${what} read failed: ${res.error.message}`);
  return res.data;
}

/** A value inside a PostgREST `or()` filter, quoted so a name with a comma, bracket or quote stays one value. */
export const orValue = (value: string): string => `"${value.replace(/["\\]/g, "\\$&")}"`;
