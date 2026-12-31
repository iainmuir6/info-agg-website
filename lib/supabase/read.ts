/** A read's rows, or a thrown error when the read failed, so a failure can never pass for "no rows". */
export function rowsOf<T>(what: string, res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(`${what} read failed: ${res.error.message}`);
  return res.data;
}
