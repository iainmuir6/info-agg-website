/** What the header's sync dot knows: when the last good run finished, and whether runs have only ever failed. */
export type EtlSync = { finishedAt: string | null; onlyFailures: boolean };

export type EtlHealth = {
  color: string;
  label: string;
  /** Just the relative-age part ("34m ago") — the mobile header shows this
   *  alone next to the dot, with no "Updated" prefix. Null when no run yet. */
  age: string | null;
};

/** Fresh (<2h) is green, stale (<26h) amber, else red. Red too when runs have failed and none ever succeeded. */
export function etlHealth({ finishedAt, onlyFailures }: EtlSync, now: number): EtlHealth {
  if (!finishedAt) {
    return onlyFailures
      ? { color: "hsl(0 72% 50%)", label: "Stale", age: null }
      : { color: "hsl(45 90% 45%)", label: "No sync data", age: null };
  }
  const ageMs = Math.max(0, now - new Date(finishedAt).getTime());
  const ageMin = Math.round(ageMs / 60_000);
  const age =
    ageMin < 60 ? `${ageMin}m ago` : ageMin < 60 * 26 ? `${Math.round(ageMin / 60)}h ago` : `${Math.round(ageMin / 1440)}d ago`;
  if (ageMs < 2 * 3600_000) return { color: "hsl(142 65% 42%)", label: `Updated ${age}`, age };
  if (ageMs < 26 * 3600_000) return { color: "hsl(45 90% 45%)", label: `Updated ${age}`, age };
  return { color: "hsl(0 72% 50%)", label: `Stale — ${age}`, age };
}
