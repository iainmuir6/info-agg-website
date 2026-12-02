"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { TickerShell } from "@/components/ticker-shell";
import { leagueShort } from "@/lib/leagues";
import { compactStatus, formatGameTime, isGameToday } from "@/lib/sports-status";
import { APP_TIME_ZONE } from "@/lib/format-date";

const POLL_INTERVAL_MS = 60_000;

/** One select for the server snapshot (app/(public)/layout.tsx) and the poll, so the two can never disagree. */
export const SPORTS_TICKER_SELECT =
  "id, home_team, away_team, home_abbrev, away_abbrev, home_logo, away_logo, home_score, away_score, status, status_detail, game_date, leagues(league)";
/** Games from the last 36h to the next 24h. */
export const sportsTickerWindow = () => ({
  from: new Date(Date.now() - 36 * 3600 * 1000).toISOString(),
  to: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
});

type Side = { abbr: string; name: string; logo: string | null; score: number | null };

export type SportsTickerItem = {
  id: string;
  /** The league's short tag ("NBA", "NCAAB", "EPL"). */
  league: string;
  leagueSlug: string;
  away: Side;
  home: Side;
  state: "final" | "live" | "scheduled";
  /** One short status: "F", "4:45 Q3", "▲ 7th", "7:30PM", "Thu 7:30PM". */
  status: string;
  at: number;
};

const STATE_ORDER = { live: 0, scheduled: 1, final: 2 } as const;

/* eslint-disable @typescript-eslint/no-explicit-any */
export function normalizeSportsRows(rows: any[]): SportsTickerItem[] {
  const items: SportsTickerItem[] = (rows ?? []).map((r: any) => {
    const status = (r.status ?? "").toLowerCase();
    const isFinal = status.includes("final");
    const isLive = !isFinal && (status.includes("progress") || status.includes("live") || status.includes("half"));
    const slug = r.leagues?.league ?? "";
    const side = (abbr: string | null, name: string | null, logo: string | null, score: number | null): Side => ({
      abbr: abbr ?? (name ?? "").slice(0, 3).toUpperCase(),
      name: name ?? abbr ?? "",
      logo: logo ?? null,
      score,
    });
    let text: string;
    if (isFinal) text = "F";
    else if (isLive) {
      const c = compactStatus(r.status_detail ?? "LIVE");
      text = [c.top, c.bottom].filter(Boolean).join(" ");
    } else {
      const time = formatGameTime(r.game_date);
      text = isGameToday(r.game_date)
        ? time
        : `${new Date(r.game_date).toLocaleDateString("en-US", { weekday: "short", timeZone: APP_TIME_ZONE })} ${time}`;
    }
    return {
      id: r.id,
      league: leagueShort(slug),
      leagueSlug: slug,
      away: side(r.away_abbrev, r.away_team, r.away_logo, r.away_score),
      home: side(r.home_abbrev, r.home_team, r.home_logo, r.home_score),
      state: isFinal ? "final" : isLive ? "live" : "scheduled",
      status: text,
      at: r.game_date ? new Date(r.game_date).getTime() : 0,
    };
  });
  // What matters now first: live games, then what's coming (soonest first), then results (latest first). Within each,
  // a league's games stay together so its tag shows once per run.
  const leagueFirst = new Map<string, number>();
  const sorted = items.sort(
    (a, b) =>
      STATE_ORDER[a.state] - STATE_ORDER[b.state] ||
      (a.state === "final" ? b.at - a.at : a.at - b.at),
  );
  sorted.forEach((g, i) => {
    const k = `${g.state}:${g.leagueSlug}`;
    if (!leagueFirst.has(k)) leagueFirst.set(k, i);
  });
  return sorted
    .map((g, i) => ({ g, i }))
    .sort(
      (x, y) =>
        STATE_ORDER[x.g.state] - STATE_ORDER[y.g.state] ||
        leagueFirst.get(`${x.g.state}:${x.g.leagueSlug}`)! - leagueFirst.get(`${y.g.state}:${y.g.leagueSlug}`)! ||
        x.i - y.i,
    )
    .map(({ g }) => g);
}
/* eslint-enable @typescript-eslint/no-explicit-any */

function Team({ side, slug, won, lost, hidden }: { side: Side; slug: string; won: boolean; lost: boolean; hidden: boolean }) {
  return (
    <Link
      href={`/${slug}/${side.abbr}`}
      tabIndex={hidden ? -1 : undefined}
      aria-label={side.name}
      className={`inline-flex items-center gap-1 hover:underline ${lost ? "text-muted-foreground" : ""} ${won ? "font-bold" : "font-semibold"}`}
    >
      {side.logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={side.logo}
          alt=""
          loading="lazy"
          className="size-4 shrink-0 object-contain"
          onError={(e) => (e.currentTarget.style.visibility = "hidden")}
        />
      ) : null}
      <span>{side.abbr}</span>
    </Link>
  );
}

export function SportsTickerClient({ items: initialItems }: { items: SportsTickerItem[] }) {
  const [items, setItems] = useState<SportsTickerItem[]>(initialItems);

  const refresh = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const supabase = createClient();
      const { from, to } = sportsTickerWindow();
      const { data } = await supabase
        .from("sports_scores")
        .select(SPORTS_TICKER_SELECT)
        .gte("game_date", from)
        .lte("game_date", to)
        .order("game_date", { ascending: false })
        .limit(30);
      const next = normalizeSportsRows(data ?? []);
      if (next.length > 0) setItems(next);
    } catch {
      // keep the last good snapshot
    }
  }, []);

  useEffect(() => {
    // An empty server snapshot (a cold cache that failed) fills on mount, not a minute later.
    const first = initialItems.length === 0 ? window.setTimeout(refresh, 0) : undefined;
    const id = setInterval(refresh, POLL_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(first);
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, initialItems.length]);

  if (items.length === 0) return null;

  const looped = [...items, ...items];

  return (
    <TickerShell label="Sports" className="bg-secondary/20">
      <div
        className="animate-ticker flex items-center h-full"
        style={{ animationDuration: `${Math.max(40, items.length * 5)}s` }}
      >
        {looped.map((g, i) => {
          const hidden = i >= items.length;
          const prev = looped[i - 1];
          // The league's tag once per run of its games, not on every game.
          const tag = !prev || prev.leagueSlug !== g.leagueSlug || prev.state !== g.state;
          const done = g.state === "final" && g.away.score != null && g.home.score != null;
          const awayWon = done && g.away.score! > g.home.score!;
          const homeWon = done && g.home.score! > g.away.score!;
          return (
            <span
              key={`${g.id}-${i}`}
              aria-hidden={hidden}
              className="inline-flex items-center gap-1.5 shrink-0 text-[10px] sm:text-xs font-mono whitespace-nowrap tabular-nums"
            >
              {tag && (
                <Link
                  href={`/${g.leagueSlug}`}
                  tabIndex={hidden ? -1 : undefined}
                  className="ml-3 sm:ml-4 rounded-sm border border-border px-1 py-px text-[9px] sm:text-[10px] tracking-wider text-muted-foreground hover:text-foreground"
                >
                  {g.league}
                </Link>
              )}
              <span className="inline-flex items-center gap-1.5 px-2 sm:px-2.5">
                <Team side={g.away} slug={g.leagueSlug} won={awayWon} lost={homeWon} hidden={hidden} />
                {g.state !== "scheduled" && <span className={homeWon ? "text-muted-foreground" : ""}>{g.away.score ?? "–"}</span>}
                <span className="text-muted-foreground/60">{g.state === "scheduled" ? "@" : "–"}</span>
                {g.state !== "scheduled" && <span className={awayWon ? "text-muted-foreground" : ""}>{g.home.score ?? "–"}</span>}
                <Team side={g.home} slug={g.leagueSlug} won={homeWon} lost={awayWon} hidden={hidden} />
                <span
                  className={`inline-flex items-center gap-1 text-[9px] sm:text-[10px] ${g.state === "live" ? "" : "text-muted-foreground"}`}
                  style={g.state === "live" ? { color: "hsl(142 65% 42%)" } : undefined}
                >
                  {g.state === "live" && <span aria-hidden className="size-1.5 rounded-full bg-current animate-pulse-dot" />}
                  {g.status}
                </span>
              </span>
            </span>
          );
        })}
      </div>
    </TickerShell>
  );
}
