/**
 * Whether the server answers right now. Ask before a `router.refresh()` nobody tapped for: when its request fails, Next
 * loads the whole page again, which offline swaps the screen for the browser's error page. `navigator.onLine` is not
 * enough, since a phone with one bar and no route says yes.
 */
export async function serverReachable(): Promise<boolean> {
  if (!navigator.onLine) return false;
  try {
    const res = await fetch("/manifest.json", {
      method: "HEAD",
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
