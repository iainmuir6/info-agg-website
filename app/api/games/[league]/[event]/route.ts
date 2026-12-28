import { unstable_cache } from "next/cache";
import { NextRequest, NextResponse } from "next/server";
import { parseGameSummary, type GameDetail } from "@/lib/espn-summary";
import { leagueBySlug } from "@/lib/leagues";
import { isAllowedSameOriginMutation } from "@/lib/security";
import { createStaticClient } from "@/lib/supabase/server";

// GET /api/games/[league]/[event] backs the live game detail on /scroll's Games cards: ESPN's free, keyless,
// unofficial summary endpoint, trimmed (lib/espn-summary.ts) from ~1MB to the few KB a card shows. Open like /scroll
// itself (Iain, 2026-12-28), so two things keep it from being a free ESPN proxy: same-origin only, and only for a game in
// our own sports_scores. The trimmed result is shared across users for 10s (ESPN sends max-age=10), so however many cards
// poll one live game, ESPN sees about one request per 10s for it.

const EVENT_ID = /^\d{1,20}$/;
const ESPN_TIMEOUT_MS = 8000;

class EspnError extends Error {
  constructor(readonly status: number) {
    super(`ESPN ${status}`);
  }
}

async function fetchSummary(sport: string, espnPath: string, event: string): Promise<GameDetail | null> {
  const url = `https://site.api.espn.com/apis/site/v2/sports/${sport}/${espnPath}/summary?event=${event}`;
  // Inside unstable_cache a fetch is never data-cached itself (the payload is too big for it anyway): only the
  // trimmed result below is.
  const res = await fetch(url, { signal: AbortSignal.timeout(ESPN_TIMEOUT_MS), headers: { accept: "application/json" } });
  if (!res.ok) throw new EspnError(res.status);
  return parseGameSummary(await res.json(), sport);
}

/** Whether the game is one of ours (unique index on league_id, event_id). A yes is kept an hour; a no throws, so made-up
 *  ids never fill the cache. */
class UnknownGame extends Error {}
const knownGame = unstable_cache(
  async (league: string, event: string) => {
    const { data, error } = await createStaticClient()
      .from("sports_scores")
      .select("id, leagues!inner(league)")
      .eq("event_id", event)
      .eq("leagues.league", league)
      .limit(1);
    if (error) throw new Error(error.message);
    if (!data?.length) throw new UnknownGame();
    return true;
  },
  ["scroll-known-game-v1"],
  { revalidate: 3600 },
);

const cachedSummary = unstable_cache(fetchSummary, ["espn-game-summary-v1"], { revalidate: 10 });

export async function GET(request: NextRequest, ctx: { params: Promise<{ league: string; event: string }> }) {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (!isAllowedSameOriginMutation(request) || (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { league, event } = await ctx.params;
  const meta = leagueBySlug(league);
  if (!meta || !EVENT_ID.test(event)) {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }

  try {
    await knownGame(meta.slug, event);
    const detail = await cachedSummary(meta.sport, meta.espn, event);
    if (!detail) return NextResponse.json({ error: "No Game" }, { status: 404 });
    return NextResponse.json(detail, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof UnknownGame) return NextResponse.json({ error: "Not Found" }, { status: 404 });
    const status = e instanceof EspnError && e.status === 404 ? 404 : 502;
    console.error(`[games] ESPN summary ${meta.slug}/${event} failed:`, e instanceof Error ? e.message : e);
    return NextResponse.json({ error: status === 404 ? "No Game" : "Upstream Failed" }, { status });
  }
}
