import {
  DOMAIN_ACCENT,
  DOMAIN_ORDER,
  STATE_COLOR,
  STATE_LABEL,
  type EtlRun,
} from "@/lib/etl-runs";
import { GOLD_TEXT, accentText } from "@/lib/contrast";

/**
 * Per-domain breakdown of one ETL run: outcome, counters, errors and notes.
 *
 * Shared by the "Latest ETL Run" panel and the expanded state of a run-history
 * row, so both read identically — the history row is not a second, thinner
 * rendering of the same data.
 */
export function EtlRunBreakdown({
  run,
  maxErrors = 4,
}: {
  run: EtlRun;
  maxErrors?: number;
}) {
  // Only domains that actually ran get a row. Listing the absent ones as four
  // near-identical "not part of this run" lines made a deliberately scoped run
  // (--news-only, or an intraday tier that carries no news) look like a full
  // run that had failed three quarters of its work.
  const ran = DOMAIN_ORDER.filter((key) => run.domains[key]);
  // A part this page has no row for still shows what went wrong in it.
  const known: readonly string[] = DOMAIN_ORDER;
  const otherErrors = Object.entries(run.domains)
    .filter(([key]) => !known.includes(key))
    .flatMap(([key, d]) => [...(d.error ? [d.error] : []), ...d.errors].map((e) => `${key}: ${e}`));
  // Results are stored when a run ends, so until then a part with none is still running, not left out.
  const running = run.status === "running";
  const notRun = DOMAIN_ORDER.filter((key) => !run.domains[key]);

  return (
    <div className="divide-y divide-border">
      {ran.map((key) => {
        const d = run.domains[key]!;
        return (
          <div
            key={key}
            className="px-3 py-1.5 border-l-[3px]"
            style={{ borderLeftColor: DOMAIN_ACCENT[key] }}
          >
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-mono uppercase tracking-wider font-bold w-16 shrink-0">
                {key}
              </span>
              <span
                className="text-[9px] font-mono tracking-widest font-bold shrink-0"
                style={{ color: accentText(STATE_COLOR[d.state]) }}
              >
                {STATE_LABEL[d.state]}
              </span>
              <span className="flex items-center gap-3 flex-wrap min-w-0">
                {d.counters.map((c) => (
                  <span key={c.label} className="text-[10px] font-mono text-muted-foreground">
                    {c.label}{" "}
                    <span className="text-foreground font-bold tabular-nums">
                      {c.count?.toLocaleString() ?? "—"}
                    </span>
                  </span>
                ))}
              </span>
            </div>

            {d.error && (
              <p className="mt-1 text-[10px] font-mono" style={{ color: "hsl(0 72% 50%)" }}>
                ↳ {d.error}
              </p>
            )}
            {d.notes.map((n) => (
              <p key={n} className="mt-1 text-[10px] font-mono text-muted-foreground">
                ↳ {n}
              </p>
            ))}
            {d.errors.slice(0, maxErrors).map((e) => (
              <p
                key={e}
                className="mt-1 text-[10px] font-mono break-words"
                style={{ color: GOLD_TEXT }}
              >
                ↳ {e}
              </p>
            ))}
            {d.errors.length > maxErrors && (
              <p className="mt-1 text-[10px] font-mono text-muted-foreground">
                ↳ … and {d.errors.length - maxErrors} more
              </p>
            )}
          </div>
        );
      })}

      {otherErrors.length > 0 && (
        <div className="px-3 py-1.5 border-l-[3px] border-l-border">
          <span className="text-[10px] font-mono uppercase tracking-wider font-bold">Other</span>
          {otherErrors.map((e) => (
            <p key={e} className="mt-1 text-[10px] font-mono break-words" style={{ color: GOLD_TEXT }}>
              ↳ {e}
            </p>
          ))}
        </div>
      )}

      {notRun.length > 0 && (
        <div className="px-3 py-1.5">
          <span className="text-[10px] font-mono text-muted-foreground">
            {running ? "Running:" : "Out of scope for this run:"}{" "}
            <span className="uppercase tracking-wider">{notRun.join(" · ")}</span>
          </span>
        </div>
      )}

      <div className="px-3 py-1.5 flex items-center justify-between gap-3 flex-wrap">
        <span className="text-[10px] font-mono text-muted-foreground tracking-wider uppercase">
          {run.errors.length
            ? `${run.errors.length} error${run.errors.length === 1 ? "" : "s"} recorded`
            : running
              ? null
              : "No errors recorded"}
        </span>
        {run.cleanupTotal != null && (
          <span className="text-[10px] font-mono text-muted-foreground">
            Retention pruned{" "}
            <span className="text-foreground font-bold tabular-nums">
              {run.cleanupTotal.toLocaleString()}
            </span>{" "}
            {run.cleanupTotal === 1 ? "row" : "rows"}
          </span>
        )}
      </div>
    </div>
  );
}
