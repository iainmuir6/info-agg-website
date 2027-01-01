"use client";

import { useLayoutEffect } from "react";

// Root-level boundary: catches errors thrown by the root layout, and by the shared (public) layout, which no nearer
// boundary wraps. Must render its own <html>/<body> because the layout did not mount, so the theme is its own too:
// the system's, unless the reader chose one (next-themes' stored choice).
export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  /** Fetches the page again; `reset` would only redraw the failed one. */
  retry: () => void;
}) {
  useLayoutEffect(() => {
    try {
      const chosen = localStorage.getItem("theme");
      if (chosen === "light" || chosen === "dark") document.documentElement.style.colorScheme = chosen;
    } catch {
      // No storage: the system's theme stands.
    }
  }, []);

  return (
    <html lang="en" style={{ colorScheme: "light dark" }}>
      <body
        style={{
          background: "light-dark(#fafafa, #0a0a0a)",
          color: "light-dark(#0a0a0a, #f5f5f5)",
          fontFamily: "monospace",
          padding: "4rem 1.5rem",
          textAlign: "center",
        }}
      >
        <h2 style={{ fontFamily: "Georgia, serif", fontSize: "1.5rem", marginBottom: "0.5rem" }}>
          Info Hub is unavailable
        </h2>
        <p style={{ opacity: 0.7, fontSize: "0.875rem", marginBottom: "1.5rem" }}>
          An unexpected error occurred{error.digest ? ` (ref ${error.digest})` : ""}.
        </p>
        <button
          onClick={() => retry()}
          style={{
            border: "1px solid currentColor",
            background: "none",
            color: "inherit",
            padding: "0.5rem 1rem",
            fontSize: "0.75rem",
            letterSpacing: "0.1em",
            textTransform: "uppercase",
            cursor: "pointer",
          }}
        >
          Try again
        </button>
      </body>
    </html>
  );
}
