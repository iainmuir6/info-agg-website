import type { Sb } from "@/lib/scroll/queries";
import { rowsOf } from "@/lib/supabase/read";

export type EconRow = { indicator_name: string; date: string; value: number };

/** The newest `rows[name]` readings of each named indicator, oldest first. One small read per indicator: PostgREST caps
 *  a response at 1000 rows and this table is past that, so any read across all of them lets the daily Treasury rows push
 *  out the monthly and quarterly series. A name with no rows is left out; a failed read throws. Shared by the home card and
 *  /economy. */
export async function readIndicators(supabase: Sb, rows: Record<string, number>): Promise<Record<string, EconRow[]>> {
  const series = await Promise.all(
    Object.entries(rows).map(async ([name, limit]): Promise<[string, EconRow[]]> => {
      const res = await supabase
        .from("economic_indicators")
        .select("indicator_name, date, value")
        .eq("indicator_name", name)
        .order("date", { ascending: false })
        .limit(limit);
      const parsed = (rowsOf("economic_indicators", res) ?? []).map((r) => ({ ...r, value: parseFloat(String(r.value)) }) as EconRow);
      return [name, parsed.reverse()];
    }),
  );
  return Object.fromEntries(series.filter(([, r]) => r.length > 0));
}
