"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { goToSignIn, signedInUserId } from "@/lib/signed-in-user";
import { leagueShort } from "@/lib/leagues";
import { TAP_Y } from "@/components/tap-area";
import {
  TRACKED_STOCKS_CAP,
  type AddStockResult,
  type StockSearchHit,
  type StockSearchResponse,
} from "@/lib/tracked-stocks-shared";
import { accentText } from "@/lib/contrast";
import { countSave } from "@/lib/save-count";
import { startSave } from "@/lib/saved-change";
import { changeColor, formatPercent, formatPrice } from "@/lib/price";
import { counted } from "@/lib/count";

export type FavoriteStock = {
  stock_id: string;
  ticker: string;
  name: string;
  asset_type: string | null;
  current_price: number | null;
  percent_change: number | null;
};

export type FavoriteTeamRow = {
  id: string;
  team_name: string;
  league: string;
  league_label: string;
};

export type FavoritePodcastRow = {
  id: string;
  show_id: string;
  name: string;
  image_url: string | null;
};

type PodcastResult = {
  showId: string;
  name: string;
  publisher: string | null;
  imageUrl: string | null;
};

type TeamResult = {
  leagueId: string;
  league: string;
  teamName: string;
  logo: string | null;
};

type AddMode = "stock" | "team" | "podcast";

/** Mode pills and the search input share one height. */
const CONTROL_H = "h-7";

/** Every search waits for a typing pause: a stock one is a Finnhub call, a podcast one a Spotify call. */
const SEARCH_DEBOUNCE_MS = 300;

/** Row-side accent is the only thing distinguishing the three kinds of
 *  favorite — they share one panel, so a per-kind header would just be three
 *  panels again with extra steps. */
const ACCENT = {
  stock: "hsl(142 65% 42%)",
  team: "hsl(25 95% 50%)",
  podcast: "hsl(340 78% 50%)",
} as const;

async function searchStocks(q: string): Promise<StockSearchResponse> {
  const res = await fetch(`/api/stocks/search?q=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error(`stock search ${res.status}`);
  return res.json();
}

async function searchTeams(q: string): Promise<TeamResult[]> {
  // Over-fetch and dedupe client-side: a team has one standings row per
  // season, and PostgREST has no DISTINCT ON.
  const { data, error } = await createClient()
    .from("sports_standings")
    .select("team_name, logo, league_id, season, leagues(league)")
    .ilike("team_name", `%${q}%`)
    .order("season", { ascending: false })
    .limit(40);
  if (error) throw error;
  const seen = new Set<string>();
  const hits: TeamResult[] = [];
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  for (const row of (data ?? []) as any[]) {
    const key = `${row.league_id}:${row.team_name}`;
    // No league slug means no team page to link the favorite to, so the
    // row would be unusable once added.
    if (!row.team_name || !row.leagues?.league || seen.has(key)) continue;
    seen.add(key);
    hits.push({
      leagueId: row.league_id,
      league: row.leagues.league,
      teamName: row.team_name,
      logo: row.logo ?? null,
    });
    if (hits.length === 8) break;
  }
  return hits;
}

async function searchPodcasts(q: string): Promise<PodcastResult[]> {
  const res = await fetch(`/api/podcasts/search?q=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error(`podcast search ${res.status}`);
  return (await res.json()).results ?? [];
}

function Row({
  accent,
  children,
  onRemove,
  removeLabel,
}: {
  accent: string;
  children: React.ReactNode;
  onRemove: () => void;
  removeLabel: string;
}) {
  return (
    <div
      className="flex items-center gap-2 px-3 py-1.5 max-sm:min-h-11 hover:bg-secondary/50 transition-colors"
      style={{ borderLeftColor: accent, borderLeftWidth: 3 }}
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">{children}</div>
      <button
        onClick={onRemove}
        aria-label={removeLabel}
        title={removeLabel}
        // The 44px reaches from the row's edge; the margin keeps it off the name's link.
        className={`${TAP_Y} before:-right-3 before:w-11 relative max-sm:ml-[18px] shrink-0 text-[10px] font-mono text-muted-foreground hover:text-foreground transition-colors`}
      >
        ×
      </button>
    </div>
  );
}

/**
 * One panel for every kind of favorite — stocks, teams and podcasts — replacing
 * the three separate watchlist cards the profile page used to stack.
 *
 * All three are searchable here. Teams come from `sports_standings`, which is
 * the closest thing to a teams table: one row per team per league per season,
 * carrying the same ESPN display name `watchlist_teams` keys on plus a logo.
 */
export function FavoritesPanel({
  initialStocks,
  initialTeams,
  initialPodcasts,
  initialTracked,
  savesRead,
}: {
  initialStocks: FavoriteStock[];
  initialTeams: FavoriteTeamRow[];
  initialPodcasts: FavoritePodcastRow[];
  /** User-added stocks across the site (global cap); null when unknown. */
  initialTracked: number | null;
  /** The saves counted when the page was read (lib/save-count.ts). */
  savesRead: number;
}) {
  const [stocks, setStocks] = useState(initialStocks);
  const [teams, setTeams] = useState(initialTeams);
  const [podcasts, setPodcasts] = useState(initialPodcasts);

  const [mode, setMode] = useState<AddMode>("stock");
  const [query, setQuery] = useState("");
  const [stockHits, setStockHits] = useState<StockSearchHit[]>([]);
  const [tracked, setTracked] = useState<number | null>(initialTracked);
  const [lastSave, setLastSave] = useState(0);
  // The page is read again when the app is reopened (RefreshOnReturn): its new lists replace the ones on screen, unless
  // they were read before the latest save here.
  const [read, setRead] = useState({ initialStocks, initialTeams, initialPodcasts });
  if (
    read.initialStocks !== initialStocks ||
    read.initialTeams !== initialTeams ||
    read.initialPodcasts !== initialPodcasts
  ) {
    setRead({ initialStocks, initialTeams, initialPodcasts });
    if (savesRead >= lastSave) {
      setStocks(initialStocks);
      setTeams(initialTeams);
      setPodcasts(initialPodcasts);
      setTracked(initialTracked);
    }
  }
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchSeq = useRef(0);
  const [teamHits, setTeamHits] = useState<TeamResult[]>([]);
  const [podcastHits, setPodcastHits] = useState<PodcastResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [noResults, setNoResults] = useState(false);
  /** The results list can be put away (Escape, a press outside) without losing the search. */
  const [open, setOpen] = useState(true);
  const searchBox = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
  }, []);

  useEffect(() => {
    const onPress = (e: PointerEvent) => {
      if (!searchBox.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPress);
    return () => document.removeEventListener("pointerdown", onPress);
  }, []);

  function clearHits() {
    setStockHits([]);
    setTeamHits([]);
    setPodcastHits([]);
  }

  function resetSearch() {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchSeq.current++;
    setSearching(false);
    setNoResults(false);
    setError(null);
    setQuery("");
    clearHits();
  }

  /** After a save: clears the search it was picked from. One typed while it was saving stays. */
  function endSearch(seq: number) {
    if (seq === searchSeq.current) resetSearch();
  }

  function handleSearch(value: string) {
    setQuery(value);
    setOpen(true);
    setError(null);
    setNoResults(false);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    // A newer keystroke invalidates any response still in flight.
    const seq = ++searchSeq.current;
    const q = value.trim();
    if (q.length < (mode === "stock" ? 1 : 2)) {
      setSearching(false);
      clearHits();
      return;
    }
    searchTimer.current = setTimeout(async () => {
      setSearching(true);
      try {
        let found: number;
        if (mode === "stock") {
          const data = await searchStocks(q);
          if (seq !== searchSeq.current) return;
          setStockHits(data.results ?? []);
          setTracked(data.tracked);
          found = data.results?.length ?? 0;
          // Nothing of our own matched and the lookup was down: that is not "No Results".
          if (found === 0 && data.lookupFailed) throw new Error("stock lookup failed");
        } else if (mode === "team") {
          const hits = await searchTeams(q);
          if (seq !== searchSeq.current) return;
          setTeamHits(hits);
          found = hits.length;
        } else {
          const hits = await searchPodcasts(q);
          if (seq !== searchSeq.current) return;
          setPodcastHits(hits);
          found = hits.length;
        }
        setNoResults(found === 0);
      } catch {
        if (seq !== searchSeq.current) return;
        clearHits();
        setError("Search Failed");
      } finally {
        if (seq === searchSeq.current) setSearching(false);
      }
    }, SEARCH_DEBOUNCE_MS);
  }

  /** A result picked by keyboard is switched off and then gone, so the box takes the focus. Not after a tap: that raises a phone's keyboard. */
  function keepFocus() {
    const on = document.activeElement;
    if (on?.closest("[data-results]") && on.matches(":focus-visible")) searchInput.current?.focus();
  }

  /** One path for every stock: the route favorites a quoted ticker and
   *  tracks-then-favorites an addable one (lib/tracked-stocks.ts). */
  async function addStock(hit: StockSearchHit) {
    keepFocus();
    setBusy(true);
    const seq = searchSeq.current;
    const saveEnded = startSave();
    setError(null);
    try {
      const res = await fetch("/api/stocks/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticker: hit.ticker }),
      });
      const data = (await res.json()) as AddStockResult | { error: string };
      if (!res.ok || !("ok" in data) || !data.ok) {
        if (res.status === 401) return goToSignIn();
        // Only a refusal (unknown ticker, no room) has words of its own to show.
        const reason = "error" in data ? data.error : "message" in data ? data.message : null;
        setError((res.status < 500 && reason) || "Couldn't Save");
        return;
      }
      setLastSave(countSave());
      setTracked(data.tracked);
      setStocks((prev) =>
        prev.some((s) => s.stock_id === data.stock.stock_id) ? prev : [...prev, data.stock],
      );
      endSearch(seq);
    } catch {
      setError("Couldn't Save");
    } finally {
      saveEnded();
      setBusy(false);
    }
  }

  async function addTeam(hit: TeamResult) {
    keepFocus();
    setBusy(true);
    const seq = searchSeq.current;
    const saveEnded = startSave();
    setError(null);
    try {
      const supabase = createClient();
      const userId = await signedInUserId(supabase);
      if (!userId) return;
      const { data: inserted, error: insertError } = await supabase
        .from("watchlist_teams")
        .insert({ user_id: userId, league_id: hit.leagueId, team_name: hit.teamName })
        .select("id")
        .single();
      if (insertError) {
        // 23505 = the (user_id, league_id, team_name) unique constraint: the team
        // is already favorited, most likely starred from its own team page.
        setError(
          insertError.code === "23505"
            ? `${hit.teamName} is already in your favorites.`
            : "Couldn't Save",
        );
      } else if (inserted) {
        setLastSave(countSave());
        const row: FavoriteTeamRow = {
          id: inserted.id as string,
          team_name: hit.teamName,
          league: hit.league,
          league_label: leagueShort(hit.league),
        };
        setTeams((prev) => (prev.some((t) => t.id === row.id) ? prev : [...prev, row]));
        endSearch(seq);
      }
    } catch {
      setError("Couldn't Save");
    } finally {
      saveEnded();
      setBusy(false);
    }
  }

  async function addPodcast(hit: PodcastResult) {
    keepFocus();
    setBusy(true);
    const seq = searchSeq.current;
    const saveEnded = startSave();
    setError(null);
    try {
      const supabase = createClient();
      const userId = await signedInUserId(supabase);
      if (!userId) return;
      const { data: inserted, error: insertError } = await supabase
        .from("watchlist_podcasts")
        .insert({ user_id: userId, show_id: hit.showId, name: hit.name, image_url: hit.imageUrl })
        .select("id, show_id, name, image_url")
        .single();
      // 23505: already saved, from another tab or device, so its stored row joins the list.
      const { data: saved, error: saveError } =
        insertError?.code === "23505"
          ? await supabase
              .from("watchlist_podcasts")
              .select("id, show_id, name, image_url")
              .eq("user_id", userId)
              .eq("show_id", hit.showId)
              .single()
          : { data: inserted, error: insertError };
      if (saveError) {
        setError("Couldn't Save");
      } else if (saved) {
        setLastSave(countSave());
        const row = saved as FavoritePodcastRow;
        setPodcasts((prev) => (prev.some((p) => p.id === row.id) ? prev : [...prev, row]));
        endSearch(seq);
      }
    } catch {
      setError("Couldn't Save");
    } finally {
      saveEnded();
      setBusy(false);
    }
  }

  /** Deletes one favorite's row; false (with the reason shown) when it could not. */
  async function removeRow(table: string, column: string, id: string): Promise<boolean> {
    setError(null);
    const saveEnded = startSave();
    try {
      const supabase = createClient();
      // Signed out, the delete would match no row and still answer without an error.
      if (!(await signedInUserId(supabase))) return false;
      const { error: e } = await supabase.from(table).delete().eq(column, id);
      if (e) throw e;
      setLastSave(countSave());
      return true;
    } catch {
      setError("Couldn't Save");
      return false;
    } finally {
      saveEnded();
    }
  }

  async function removeStock(stockId: string) {
    if (!(await removeRow("watchlist_stocks", "stock_id", stockId))) return;
    setStocks((prev) => prev.filter((s) => s.stock_id !== stockId));
    // Removing the last favorite can auto-untrack it (supabase/15).
    const { count } = await createClient()
      .from("tracked_stocks")
      .select("stock_id", { count: "exact", head: true });
    if (count != null) setTracked(count);
  }

  async function removeTeam(id: string) {
    if (await removeRow("watchlist_teams", "id", id)) setTeams((prev) => prev.filter((t) => t.id !== id));
  }

  async function removePodcast(id: string) {
    if (await removeRow("watchlist_podcasts", "id", id)) setPodcasts((prev) => prev.filter((p) => p.id !== id));
  }

  const total = stocks.length + teams.length + podcasts.length;
  const addedShowIds = new Set(podcasts.map((p) => p.show_id));
  const addedStockIds = new Set(stocks.map((s) => s.stock_id));
  const trackingFull = tracked != null && tracked >= TRACKED_STOCKS_CAP;
  const addedTeamKeys = new Set(teams.map((t) => `${t.league}:${t.team_name}`));

  return (
    <div className="border border-border">
      <div className="px-3 py-1.5 border-b border-border flex items-center justify-between gap-2">
        <span className="text-[10px] font-mono tracking-widest uppercase font-bold">Favorites</span>
        <div className="flex items-center gap-2.5">
          {([
            ["stock", stocks.length, "Stock"],
            ["team", teams.length, "Team"],
            ["podcast", podcasts.length, "Podcast"],
          ] as const).map(([kind, count, one]) => (
            <span key={kind} className="flex items-center gap-1 text-[9px] font-mono text-muted-foreground">
              <span className="w-1.5 h-1.5 shrink-0" style={{ backgroundColor: ACCENT[kind] }} />
              {counted(count, one)}
            </span>
          ))}
          {tracked != null && (
            <span className="text-[9px] font-mono text-muted-foreground tabular-nums">
              {tracked}/{TRACKED_STOCKS_CAP} Tracked
            </span>
          )}
        </div>
      </div>

      {total === 0 ? (
        <p className="px-3 py-4 text-[11px] font-mono text-muted-foreground">
          Nothing favorited yet — search for a stock, team or podcast below.
        </p>
      ) : (
        <div className="divide-y divide-border">
          {stocks.map((s) => (
            <Row
              key={`stock-${s.stock_id}`}
              accent={ACCENT.stock}
              onRemove={() => removeStock(s.stock_id)}
              removeLabel={`Remove ${s.ticker} from favorites`}
            >
              <Link href={`/markets/${s.ticker}`} className="flex items-center gap-2 min-w-0 flex-1 hover:underline">
                <span className="text-[11px] font-mono font-bold shrink-0">{s.ticker}</span>
                <span className="text-[10px] font-mono text-muted-foreground truncate">{s.name}</span>
              </Link>
              {s.current_price != null && (
                <span className="text-[11px] font-mono tabular-nums shrink-0">{formatPrice(s.current_price, s.asset_type)}</span>
              )}
              {s.percent_change != null && (
                <span
                  className="text-[10px] font-mono tabular-nums shrink-0"
                  style={{ color: changeColor(s.percent_change) }}
                >
                  {formatPercent(s.percent_change)}
                </span>
              )}
            </Row>
          ))}

          {teams.map((t) => (
            <Row
              key={`team-${t.id}`}
              accent={ACCENT.team}
              onRemove={() => removeTeam(t.id)}
              removeLabel={`Remove ${t.team_name} from favorites`}
            >
              <span className="text-[9px] font-mono uppercase tracking-wider text-muted-foreground w-10 shrink-0">
                {t.league_label}
              </span>
              <Link
                href={`/${t.league}/${encodeURIComponent(t.team_name)}`}
                className="text-[11px] font-mono truncate hover:underline"
              >
                {t.team_name}
              </Link>
            </Row>
          ))}

          {podcasts.map((p) => (
            <Row
              key={`podcast-${p.id}`}
              accent={ACCENT.podcast}
              onRemove={() => removePodcast(p.id)}
              removeLabel={`Remove ${p.name} from favorites`}
            >
              {p.image_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.image_url} alt="" className="w-5 h-5 shrink-0 object-cover rounded-sm" />
              ) : (
                <span className="w-5 h-5 shrink-0" />
              )}
              <span className="text-[11px] font-mono truncate">{p.name}</span>
            </Row>
          ))}
        </div>
      )}

      {/* Add row — one search box, switched between the three kinds */}
      <div
        ref={searchBox}
        className="px-3 py-2 border-t border-border relative"
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          // A result that had the focus goes with the list; the box opens it on focus, so it is closed after.
          if ((e.target as Element).closest("[data-results]")) searchInput.current?.focus();
          setOpen(false);
        }}
      >
        <div className="flex items-center gap-2">
          <div className={`flex items-stretch gap-0.5 shrink-0 ${CONTROL_H}`}>
            {(["stock", "team", "podcast"] as const).map((m) => (
              <button
                key={m}
                onClick={() => { setMode(m); resetSearch(); }}
                aria-pressed={mode === m}
                className={`text-[9px] font-mono uppercase tracking-wider px-1.5 transition-colors ${
                  mode === m ? "bg-foreground text-background font-bold" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={query}
            onChange={(e) => handleSearch(e.target.value)}
            ref={searchInput}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            placeholder={
              mode === "stock" ? "Ticker" : mode === "team" ? "Team" : "Podcast"
            }
            aria-label={mode === "stock" ? "Search tickers" : mode === "team" ? "Search teams" : "Search podcasts"}
            className={`flex-1 min-w-0 ${CONTROL_H} text-[11px] font-mono bg-transparent border border-border px-2 outline-none focus:border-foreground placeholder:text-muted-foreground`}
          />
        </div>

        {searching && <p className="text-[10px] font-mono text-muted-foreground mt-1">Searching…</p>}
        {noResults && !searching && <p className="text-[10px] font-mono text-muted-foreground mt-1">No Results</p>}

        {open && mode === "stock" && stockHits.length > 0 && (
          <div data-results className="absolute left-3 right-3 top-full z-10 border border-border bg-background divide-y divide-border shadow-sm max-h-64 overflow-y-auto">
            {stockHits.map((s) => {
              const added = s.status === "favorite" || (!!s.stockId && addedStockIds.has(s.stockId));
              const addable = !added && s.status === "addable";
              const full = addable && trackingFull;
              return (
                <button
                  key={s.ticker}
                  disabled={busy || added || full}
                  onClick={() => addStock(s)}
                  className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-muted transition-colors disabled:opacity-50"
                >
                  <span className="text-[11px] font-mono font-bold shrink-0">{s.ticker}</span>
                  <span className="text-[10px] font-mono text-muted-foreground truncate">{s.name}</span>
                  {added && <span className="text-[9px] font-mono text-muted-foreground ml-auto shrink-0">Added</span>}
                  {addable && (
                    <span
                      className="text-[9px] font-mono uppercase tracking-wider ml-auto shrink-0 border px-1.5 py-0.5"
                      style={full ? undefined : { color: accentText(ACCENT.stock), borderColor: ACCENT.stock }}
                    >
                      {full ? "Full" : "Add"}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {open && mode === "team" && teamHits.length > 0 && (
          <div data-results className="absolute left-3 right-3 top-full z-10 border border-border bg-background divide-y divide-border shadow-sm max-h-64 overflow-y-auto">
            {teamHits.map((t) => {
              const added = addedTeamKeys.has(`${t.league}:${t.teamName}`);
              return (
                <button
                  key={`${t.leagueId}-${t.teamName}`}
                  disabled={busy || added}
                  onClick={() => addTeam(t)}
                  className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-muted transition-colors disabled:opacity-50"
                >
                  {t.logo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={t.logo} alt="" className="w-4 h-4 shrink-0 object-contain" />
                  ) : (
                    <span className="w-4 shrink-0" />
                  )}
                  <span className="text-[9px] font-mono uppercase tracking-wider text-muted-foreground w-10 shrink-0">
                    {leagueShort(t.league)}
                  </span>
                  <span className="text-[11px] font-mono truncate">{t.teamName}</span>
                  {added && <span className="text-[9px] font-mono text-muted-foreground ml-auto shrink-0">Added</span>}
                </button>
              );
            })}
          </div>
        )}

        {open && mode === "podcast" && podcastHits.length > 0 && (
          <div data-results className="absolute left-3 right-3 top-full z-10 border border-border bg-background divide-y divide-border shadow-sm max-h-64 overflow-y-auto">
            {podcastHits.map((s) => {
              const added = addedShowIds.has(s.showId);
              return (
                <button
                  key={s.showId}
                  disabled={busy || added}
                  onClick={() => addPodcast(s)}
                  className="w-full text-left px-3 py-1.5 flex items-center gap-2 hover:bg-muted transition-colors disabled:opacity-50"
                >
                  {s.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={s.imageUrl} alt="" className="w-6 h-6 shrink-0 object-cover rounded-sm" />
                  ) : (
                    <span className="w-6 h-6 shrink-0" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-mono truncate">{s.name}</span>
                    {s.publisher && (
                      <span className="block text-[9px] font-mono text-muted-foreground truncate">{s.publisher}</span>
                    )}
                  </span>
                  {added && <span className="text-[9px] font-mono text-muted-foreground shrink-0">Added</span>}
                </button>
              );
            })}
          </div>
        )}

        {error && <p className="text-[10px] font-mono text-red-500 mt-1">{error}</p>}
      </div>
    </div>
  );
}
