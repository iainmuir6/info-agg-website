import { LEAGUES } from "@/lib/leagues";

/**
 * Canonical public site origin (no trailing slash).
 * Set NEXT_PUBLIC_SITE_URL in production (e.g. https://your-app.vercel.app).
 */
export function getSiteUrl(): string {
  const fromEnv = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
  if (fromEnv) return fromEnv;

  if (typeof window !== "undefined") {
    return window.location.origin;
  }

  if (process.env.NODE_ENV === "development") {
    return "http://localhost:3000";
  }

  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }

  return "http://localhost:3000";
}

export function getAuthCallbackUrl(): string {
  return `${getSiteUrl()}/auth/callback`;
}

/** An auth page that carries where the reader was going; `next` must already be a safe path. */
export function withNext(path: string, next: string | undefined): string {
  return next ? `${path}?next=${encodeURIComponent(next)}` : path;
}

/** Same-origin path only; avoids open redirects after auth callback. */
export function isSafeAuthNextPath(path: string): boolean {
  if (!path.startsWith("/") || path.startsWith("//")) return false;
  if (path.includes("\\") || path.includes("://")) return false;
  if (path.startsWith("/auth/callback")) return false;

  if (path === "/") return true;

  const prefixes = [
    "/auth/",
    "/profile",
    "/watchlist",
    "/premium",
    "/dashboard",
    "/scroll",
    // Where a favorite can be saved: an ended session returns to the page the star was on.
    "/markets",
    "/media",
    ...LEAGUES.map((l) => `/${l.slug}`),
  ];

  return prefixes.some((p) =>
    p.endsWith("/")
      ? path.startsWith(p)
      : path === p || path.startsWith(`${p}/`),
  );
}
