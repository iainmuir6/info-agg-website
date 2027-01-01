# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## ETL Performance Requirement

The full ETL (five fetch domains in parallel, then the `summary` domain sequentially) **must complete in under 60 seconds**. If it takes longer, that is a bug. The historical hang was caused by global rate-limiter locks sleeping while held, which serialized parallel workers. Never introduce a shared global lock that sleeps inside it — use per-key locks only.

## Commands

```bash
# Development
pnpm dev          # Start Next.js dev server with Turbopack (localhost:3000)
pnpm build        # Production build
pnpm lint         # ESLint

# ETL (Python — run from repo root)
source _agg_venv/bin/activate && python src/api/run_etl.py  # Daily run (all domains)
python src/api/run_etl.py --sports-only
python src/api/run_etl.py --markets-only                    # Quotes + news + economic indicators
python src/api/run_etl.py --news-only
python src/api/run_etl.py --media-only
python src/api/run_etl.py --misc-only                       # Weather, holidays, country, word, wiki, fact
python src/api/run_etl.py --summary-only                    # Regenerate the AI briefings alone (day + week)
python src/api/run_etl.py --skip-summary                    # Skip the AI briefings (no Gemini call)
python src/api/run_etl.py --summary-only --force-summary    # Regenerate both briefings even if current (queues a briefing push)
python src/api/summary/summary_db_helper.py --dry-run       # Print the numbered briefing context, source map and schema; no Gemini, no write
python src/api/test_summary_citations.py                    # Offline tests for the citation resolver
python src/api/run_etl.py --cleanup --season-schedules      # What the daily cron runs (+ retention cleanup)
python src/api/run_etl.py --test                            # Dry-run: one sample call per Finnhub/FMP/Frankfurter/FRED/ESPN endpoint + 2 NYT RSS feeds (src/api/run_test.py, 16 cases), no DB writes

# Tiered intraday refresh (the frequent counterpart to the daily run — no backfill, budget-aware)
python src/api/run_quick_refresh.py --tier a                 # 9 slots/day: quotes + scoreboards + market news
python src/api/run_quick_refresh.py --tier b                 # 6 slots/day: tier A + NYT RSS headlines + ESPN news + FX/commodities

# Historical score backfill (one-off / recovery — safe to re-run, upserts by event)
python src/api/backfill_scores.py --season current           # Current season, all leagues
python src/api/backfill_scores.py --leagues wnba --season 2026
python src/api/backfill_scores.py --leagues nfl,nba --season 2023,2024,2025
python src/api/backfill_scores.py --start 2026-04-01 --end 2026-07-29
python src/api/backfill_scores.py --season current --dry-run # Show the plan, write nothing
python src/api/test_nyt_rss.py                              # Offline tests for the NYT RSS parser and news sync

# See src/api/docs/RUNBOOK.md for the full daily-run guide
```

> `run_db_seed.py` (initial seed / historical OHLCV+news+sports backfill) was moved to
> `src/api/archive/` and is currently **broken** — it calls `run_sports_etl()` with a
> `backfill_days` kwarg it no longer accepts (its NYT Archive phase was deleted with the NYT APIs).
> There is presently no working initial-seed path; `src/api/docs/RUNBOOK.md`'s "Initial Seed"
> section documents the old (now non-functional) design for reference only. Score history has a
> working equivalent — `backfill_scores.py`, above — quote history does not yet, and news history
> never will (RSS has no archive).

## ETL Scheduling

**Vercel Cron is the clock; GitHub Actions is the runtime.** Both workflows are
`workflow_dispatch`-only — neither has a `schedule:` trigger. `vercel.json` holds the real
cadence: 16 once-per-day cron entries hitting `GET /api/cron/etl?job=daily|a|b`, each firing
an immediate dispatch.

This is deliberate. GitHub's `schedule:` trigger is best-effort and delivery for this repo
collapsed on 2026-08-27: the 10:43 UTC daily started landing between 14:58 and 21:14 UTC and
intraday runs dropped from ~34/day to 3–5, leaving the site 8–12h stale every morning.
**Do not move the schedule back into the workflow files.**

Vercel Hobby allows 100 cron entries but each runs at most **once per day** with **±59 min**
precision, hence one entry per hour slot rather than a `*/15` expression. The morning is sized
against the worst case: the `0 9 * * *` daily entry fires by 09:59 UTC and finishes ~2 min
later, so it is always done before 11:00 UTC — before 7am ET under both EDT and EST — with
Tier B entries at 10/11/12 UTC covering the 7–9am ET window. After that, Tier A and Tier B
alternate roughly hourly to 23 UTC, plus Tier A at 01 UTC (9 Tier A and 6 Tier B entries in all). FMP budget: 6 Tier B x 3 commodity
quotes + the daily's 10 (3 commodities + treasury + 6 macro indicators; real GDP comes from FRED) = 28 of the 250/day cap.

## ETL Import Constraint

The scheduled runs install **`requirements.txt`**, the only requirements file. So **any module
reachable from `run_etl.py` or `run_quick_refresh.py` must import only `requirements.txt` packages
at module scope.** Anything else (numpy, pandas, plotly) belongs inside the
functions that need it, or behind a `try/except ModuleNotFoundError` with a guard.

This is not theoretical. `misc/weather.py` carries Plotly chart builders alongside the two
fetchers the ETL actually uses, and imported numpy/pandas/plotly at the top. Because
`run_etl.py` imports `misc.misc_db_helper` unconditionally, that made the whole pipeline
unimportable without them — the daily run and both intraday tiers died at import with
`ModuleNotFoundError: No module named 'numpy'` *before* they could record an `etl_runs` row, so
the failure was invisible to the dashboard. It went unnoticed for months only because the Actions
runner image happened to ship numpy; the runs were depending on an incidental system package.

## Rate Limits

See [`src/api/docs/RATE_LIMITS.md`](src/api/docs/RATE_LIMITS.md) for per-API limits, daily caps, and how rate limiting is implemented in each fetcher.

## ETL Run Status

`etl_runs.status` is `success` | `partial` | `failed`, and both orchestrators exit **1 only on
`failed`** — which is what makes GitHub email about a run. The intraday tiers deliberately absorb a
lost upstream (ESPN 403ing the runner, Finnhub 429s, NYT RSS down) as `partial`/exit 0 and only fail once the
outage persists across several runs; the daily run stays strict. Before changing what fails a run —
or adding alerting on top of it — read
[`src/api/docs/RUNBOOK.md`](src/api/docs/RUNBOOK.md#run-status-what-counts-as-a-failure)'s
"Run Status" section, which spells out per domain what is the upstream's fault (degrades) and what
is ours (always fails).

## Environment Variables

`.env.local` (Next.js frontend + ETL):
- `NEXT_PUBLIC_SITE_URL` — Public site origin with no trailing slash (e.g. `https://your-app.vercel.app` or `http://localhost:3000`). Used for metadata, auth email `redirectTo` URLs, and the invite API’s `app_url` / callback links. On Vercel, set this to your production (or preview) URL.
- `NEXT_PUBLIC_SUPABASE_URL` — Supabase project URL
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — Supabase anon/publishable key (frontend)
- `SUPABASE_SERVICE_ROLE_KEY` — Service role key (ETL writes, `POST /api/auth/invite`)

**Supabase Auth → URL configuration:** Add redirect URLs for the auth callback route, e.g. `http://localhost:3000/auth/callback` and `${NEXT_PUBLIC_SITE_URL}/auth/callback`.
- API keys for fetchers: `FINNHUB_API_KEY_1/_2/_3`, `FMP_API_KEY`. Each fetcher rotates over the distinct non-empty values, so unset or repeated slots are harmless. **The Finnhub keys are also needed on Vercel** (Production + Preview): `lib/finnhub.ts` uses them for the tracked-stock search and add (free tier, no per-use cost). `.env.example` lists every name.
- NYT headlines need no key: `news/nyt.py` reads NYT's public RSS (NYT closed its developer APIs; keys die from 2027-01-04). `NEWS_SOURCE` (default `nyt`) picks the news adapter in `news_db_helper.NEWS_ADAPTERS`; only `nyt` exists. See `docs/nyt-api-replacement-plan.md`.
- `ETL_LOG_LEVEL` — optional Python log level for the ETL (default `INFO`).
- `WEATHER_API_KEY` — Visual Crossing timeline API. Powers the weather cards. Billed per *day of data*, so cost is `WEATHER_LOCATIONS` × `FORECAST_DAYS` (currently **6 cities × 5 days = 30 records/run**) against 1,000/day.
- `CALENDAR_API_KEY` — Calendarific. Powers the upcoming-holidays card. 500/month free; the daily run uses ~30.
- `COUNTRIES_API_KEY` — REST Countries **v5** (`api.restcountries.com`, bearer auth). **Its free tier is 1,000 requests per MONTH, not per day** — `misc_db_helper._country_is_current()` therefore skips the fetch when today's rotation pick is already stored, capping it at one call per calendar day however often the daily run is dispatched. v3.1 is deprecated and silently returns a stub that parses as JSON with none of the expected keys, which is how the old fetcher produced a row of `None`s without raising.
- `YOUTUBE_API_KEY` — YouTube Data API v3 key (API key only, no OAuth). Powers the trending-videos feed. `videos.list` with `chart=mostPopular` costs 1 unit against a 10,000/day quota, so a daily run is negligible. Create at https://console.cloud.google.com/apis/credentials with the YouTube Data API v3 enabled.
- Spotify playlists/podcast embeds (`lib/top-podcasts.ts`) need no backend fetch — they're live `<iframe>`s, not ETL-synced. `SPOTIFY_CLIENT_ID`/`SPOTIFY_CLIENT_SECRET` are still required, though: `app/api/podcasts/search` uses them (client-credentials flow, `lib/spotify-search.ts`) to power the "search a podcast to favorite" UI on `/profile`. Reddit was removed.
- `GEMINI_API_KEY` — Google Gemini (AI Studio). Powers the two AI briefing cards. Optional: unset
  means both cards skip with a note, exactly like the misc keys. Free tier is ~1,500 req/day and the
  daily run spends **at most 2**, so the quota is never the constraint — availability is. Create at
  https://aistudio.google.com/apikey. `GEMINI_MODEL` optionally pins a model ahead of the built-in
  candidate list. **Not** the same as `GOOGLE_API_KEY`, which is the YouTube Data API key; the
  summary domain deliberately does not fall back to it.
- `GITHUB_DISPATCH_TOKEN` — fine-grained PAT with Actions read/write on this repo. Required by `POST /api/etl` (the `/dashboard` admin trigger button) to fire `workflow_dispatch` against `.github/workflows/daily-etl.yml` / `intraday-refresh.yml`, since Vercel serverless has no Python runtime to run the ETL in-process.
- `GITHUB_REPOSITORY` (default `iainmuir6/info-agg-website`) / `GITHUB_DISPATCH_REF` (default `main`) — override the target repo/branch for the workflow dispatch above.
- `CRON_SECRET` — **required for the site to refresh at all.** Vercel Cron (`vercel.json`) attaches `Authorization: Bearer $CRON_SECRET` to its invocations of `GET /api/cron/etl` only when this variable is set on the project; the route fails closed (503) without it, and no ETL runs. Neither workflow has a `schedule:` trigger any more — see the ETL Scheduling section below.
- `VERCEL_ANALYTICS_TOKEN` — Vercel access token (vercel.com/account/tokens) scoped to the team that owns the project. Read server-side by `lib/web-analytics.ts` to query the Web Analytics API for `/dashboard/activity`; unset means that page shows a setup notice. `VERCEL_ANALYTICS_PROJECT_ID` / `VERCEL_ANALYTICS_TEAM_ID` optionally override the built-in ids. The data itself comes from `<Analytics />` in `app/layout.tsx`, and needs Analytics enabled on the Vercel project.
- `WIDGET_USER_ID` — Supabase user id of the account whose favorites `GET /api/widget` serves. Whoever opens that URL can see which teams and tickers the account follows. Unset, the route answers 503 and the widget has no data.
- `REVALIDATE_SECRET` — bearer token `POST /api/revalidate` checks before calling `revalidateTag("etl-data")`. The GitHub Actions ETL workflow calls this after a successful run so the site's cached data refreshes within seconds.

## Architecture

This is a personal information aggregator ("Info Hub") with two layers:

### Next.js Frontend (`app/`, `components/`, `lib/`)

- **Inside Assistant** (`lib/assistant-frame.ts`): only the app itself and `https://assistant.iamuir.com` may frame it. There `<html>` gets `data-in-assistant` and `AssistantReady` posts the path and theme color. Read the top inset as `var(--safe-top)`, never `env(safe-area-inset-top)`; outside links take `target="_blank" rel="noopener"`.

**Route groups:**
- `app/(public)/` — Public-facing pages with a shared newspaper-style layout (`layout.tsx`). Routes: `/` (Command Center dashboard), `/news`, `/sports`, `/[league]` (league page), `/[league]/[team]` (`/sports/[league]/[team]` is a legacy redirect to it), `/markets`, `/markets/[ticker]`, `/media`, `/misc` (Almanac), `/summary` (the two AI briefings in full — reachable only from their Command Center cards, deliberately not in `NAV_LINKS`), `/economy`, `/profile` (favorites + podcast search, signed-in users), `/dashboard` (ETL run monitoring + trigger, `super_admin` only), `/dashboard/activity` (site traffic from Vercel Web Analytics — range picker, period-over-period KPIs, and click-to-filter breakdowns by page/route/referrer/country/device/browser/OS/UTM; `super_admin` only)
  - Masthead row (phone): the logo slot is a size container taking the row's leftover width; when it is too narrow the short date drops first, then INFO HUB, leaving the mark, never wrapping or clipping beside the controls (`app/globals.css` "Masthead fit"). Signed out at 320 shows the mark only, 375 adds INFO HUB, 390 shows all three. Signed in, the tools hold the Scroll circle (`GalleryVerticalEnd`, links `/scroll`; signed out too, where a phone's ETL status is the dot alone so INFO HUB still fits) beside the profile bubble: 28 + 10 + 28px, still a little narrower than Sign In (~75px), so the logo slot is never narrower than signed out. On a phone, signed in, the bubble opens a menu with Profile and the Light/Dark/System theme, and the separate theme button leaves the row (`components/profile-menu.tsx`; Iain, 2026-12-09); from sm the bubble stays a link beside the theme button
  - `/misc` cards carry anchor ids (`CardShell` `id`, from `almanacAnchor` in `lib/scroll/items.ts`, shared with `/scroll` so the two cannot drift)
  - My Location weather (Iain, 2026-12-09: "Live local card" on /scroll and the Almanac page): a live card for the reader's own location leads the weather cards on `/misc` and on /scroll's Almanac; the six ETL cities follow unchanged. The browser's Geolocation API is asked once per device (on the first visit to either page; coarse, `maximumAge` 30 min); the answer stays in localStorage (`info-agg:geo:v1`: coordinates rounded to 2 decimals, or a denial). Declined or unavailable means no card and no prompt again, and both pages are exactly as before (New York first); a later revoke becomes a stored denial on the next visit. Inside Assistant (`html[data-in-assistant]`) neither holds: its frame has no geolocation, so a refusal there is never stored and a stored place is still used (storage is shared with the site on its own, whose card a stored denial would turn off). Data comes straight from the browser, never through our server or into one of our URLs: Open-Meteo's forecast (free, keyless, CORS-open; fahrenheit, mph, `timezone=auto`, 5 days) and BigDataCloud's client-side reverse geocode for "City,Region" (US states as postal codes; title "My Location" when it has no place). A reading is reused 15 minutes (memory, then sessionStorage `info-agg:weather-local:v1`). `lib/weather-local.ts` (pure, tested) maps WMO `weather_code` and `is_day` onto the Visual Crossing icon and conditions strings, so the existing `WeatherCard` and /scroll weather card render it with no fork; fetching is `components/use-local-weather.ts`, the `/misc` card `components/local-weather-card.tsx` (anchor `weather-my-location`; nothing reserved until data arrives)
- `app/(scroll)/scroll/` — `/scroll`, the full-screen two-axis card scroller, open to everyone (Iain, 2026-12-28). Signed out: one shared deck with no favorites (`loadPublicDeck`, cached 60s with tag `etl-data` and never served from hours ago: `lib/windowed-cache.ts`; a deck with a failed category is never cached), seen state under `guest`, and location is never asked for or read (`useLocalWeather(false)`). Signed in: read per request, favorites lead, My Location weather as below. Renders under the root layout only (no masthead, nav or footer). Up and down move within a category, left and right switch News, Games, Markets, Almanac, Media (no AI briefing; Media last, Iain 2026-12-09); past a category's end it wraps to the next, and once every card in every category is seen it shows one All Caught Up card. Favorites lead, then newest. Keyset-paged (never offset; `id` tie-break, raw timestamps) inside fixed windows measured from the page-load anchor: News 48h, Games -36h to +24h, market news 48h, videos fetched in 48h (`lib/scroll/queries.ts`; the windows are what make caught-up reachable). College leagues come in only through a favorite team's games, and company news only for favorite stocks (Iain, 2026-12-09: a big college day is 100+ games, and every core ticker's company news was ~1,070 stories in 48h); market news and every ticker's price stay. Seen state is per device in localStorage (`info-agg:scroll:seen:v1:<user>`, 14-day prune, 4000 cap); game keys carry the state, so a game returns when it goes live and again when final. Navigation, wrap and caught-up live in `lib/scroll/deck.ts`, swipe maths in `lib/scroll/gesture.ts`, row-to-card and ordering in `lib/scroll/items.ts`, the Markets news merge in `lib/scroll/merge.ts` (all pure, tested); the first page loads server-side in `lib/scroll/load.ts`, later pages run the same `queries.ts` from the browser. `components/scroll/`: the deck (five cards mounted, two transform tracks), `use-swipe.ts` (pointer events, DOM transforms, no React state per frame; Reduce Motion cross-fades) and the cards. /scroll has its own immersive look, not the site's newspaper one (Iain, 2026-12-09), keeping the site's fonts and category colours: every card is full-bleed on a phone and a tall rounded window over a blurred copy of its own background from sm; photo, video, podcast, game (team-colour split) and weather (sky by condition) cards are dark-on-image in either theme (the frame carries `.dark`), quotes and the typographic Almanac cards follow the theme. The top bar floats over the card as glass (`.scroll-glass`, tabs 44px, one sliding underline). Depth and parallax run off the same DOM writes as the tracks: each card's window scales and dims as it leaves, its background lags, its big numbers roll in (`[data-depth]`, `[data-dim]`, `[data-parallax]`, `[data-roll]`, resting values by slot in `app/globals.css` "Scroll depth"). The quote card's price chart has a hover-only date and price tooltip like the win-probability chart. Markets opens on the Indices card (Iain, 2026-12-09): four stacked rows, no pill, of SPY (S&P 500), QQQ (Nasdaq 100), IWM (Russell 2000) and VXUS (International) from the core quotes (two by two on a phone on its side), each box its own link to `/markets/[ticker]` with price, day move and a month's sparkline (the same `PriceChart`), the card itself no link (Enter opens the first box); its seen key is `indices:<Eastern day of the newest quote>`, and those four tickers are not repeated as quote cards (`indicesItem`/`splitIndices` in `lib/scroll/items.ts`). Media puts every podcast (favorites, then the curated shows) before the videos, which page in after them (`orderMedia`; Iain, 2026-12-09: "move spotify above youtube"). Each podcast card shows the show's latest episode (Iain, 2026-12-09): one Spotify `/v1/shows/{id}/episodes?limit=1&market=US` call per show in parallel (`getLatestEpisode` in `lib/spotify-search.ts`, cached an hour a show by `lib/podcast-episodes.ts`, so one that fails holds back no other; failure-soft: a failed show keeps the plain show card, and a failed or partial answer is never cached (`lib/complete-only.ts`, the covers too); the signed-out deck takes both outside its own 60s cache, since a cache read inside another is skipped), shaped and labelled in `lib/scroll/episodes.ts` (age "New", "Yesterday", "3 Days Ago", then the date; "1h 12m"; HTML stripped); the card opens the episode, and its seen key carries the episode id so a new episode is unseen again. News and market-news cards show the whole headline and the whole abstract or summary, never clamped or hidden (Iain, 2026-12-09: "for news show the full abstract too"): `lib/scroll/fit.ts` shrinks both together by combined length for a 375x667 stage and scales up by the smaller of the width and height ratios. Each Almanac kind has its own field (Iain, 2026-12-09: "the almanac cards could be a lot better designed"): weather on its sky with big high and low, sunrise and sunset and a five-day range-bar list; the word on ruled paper with pronunciation and part-of-speech chips; a fact as a pull-quote on a violet field; holidays as calendar tiles with "In N Days" on dot paper; On This Day as a year-marker timeline on a hatched field; Wikipedia and the country full-bleed on their own blurred picture (thumbnail, flag) with glass panels, falling back to a typographic field; helpers in `lib/scroll/almanac.ts`. The My Location weather card (see `/misc` above; 2026-12-09) joins the Almanac as its first card in the browser: a fresh cached reading at mount, else when it arrives (`localWeatherItem` in `lib/scroll/items.ts`, `prependItem` in `lib/scroll/deck.ts`); seen key `weather:local:<Eastern day>`. It never moves the card on screen: arriving while the reader is in the Almanac, it waits for their next step or tab, and the index shifts with it so seen state, paging, wrap and the count hold. Games cards fill the stage and carry live ESPN detail (Iain, 2026-12-09): the linescore with clock and possession, a win-probability game flow (hidden when ESPN has none: upcoming games, hockey, soccer, college baseball; hover-only tooltip for mouse and pen, never touch, so swipes are untouched), leaders per team and a few key team stats, never play-by-play. Only the live game on screen polls (`components/scroll/use-game-detail.ts`, every 15s, paused while the tab is hidden, stopped when the card leaves the screen or the game goes final); a final or upcoming game is fetched once and kept for the session, and the cards one swipe away get that one fetch ahead (never a poll). A failed fetch leaves the scoreboard view. The game item carries `eventId` (`event_id` in `GAME_SELECT`). Trimming is pure in `lib/espn-summary.ts`, tested against trimmed real payloads in `lib/__fixtures__/espn/`; the parts are `components/scroll/game-detail.tsx`
- `app/(auth)/auth/` — Auth pages: login, sign-up, sign-up-success, forgot-password, update-password, error. Shared two-pane shell in `layout.tsx` (masthead pane on `lg+`, collapses on a phone)
- `app/auth/callback/route.ts` — Supabase PKCE exchange (`GET /auth/callback?code=…&next=…`)
- `app/(auth)/auth/confirm/route.ts` — email OTP verification (`GET /auth/confirm?token_hash=…&type=…&next=…`, `verifyOtp`)
- `app/auth/sign-in/route.ts` — `POST /auth/sign-in`, the target of the login form's native submit. Same-origin checked (`isAllowedSameOriginMutation`), `next` validated (`isSafeAuthNextPath`), 303 on success so the browser follows with GET. Errors come back as `/auth/login?error=…`; the submitted email is deliberately not echoed onto the URL
- `app/api/etl/` — `POST /api/etl` (`super_admin` only) fires a `workflow_dispatch` against `.github/workflows/daily-etl.yml` (or `intraday-refresh.yml` with `{ mode: "quick" }`) and returns immediately — Vercel serverless has no Python runtime, so the ETL always runs on GitHub Actions, never in-process. Progress shows up in `info_agg.etl_runs` and the Actions tab.
- `app/api/cron/etl/` — `GET /api/cron/etl?job=daily|a|b` (bearer `CRON_SECRET`) — the unattended scheduler. Called by the 16 cron entries in `vercel.json`; each fires a `workflow_dispatch` and records `triggered_by='cron'`. Shares `lib/github-dispatch.ts` with `POST /api/etl`.
- `app/api/revalidate/` — `POST /api/revalidate` (bearer `REVALIDATE_SECRET`) — called by the GitHub Actions workflow after a successful run to `revalidateTag("etl-data")` so the site picks up new rows within seconds.
- `app/api/auth/invite/` — `POST /api/auth/invite` with `{ "email": "…" }` — `super_admin` only; sends Supabase invite email (callback → update-password)
- `app/api/podcasts/search/` — client-credentials Spotify search backing the "favorite a podcast" UI on `/profile`
- `app/api/stocks/search/` (GET) and `app/api/stocks/track/` (POST `{ ticker }`) — signed-in, same-origin. The Favorites stock search and the one stock add path (see **Tracked stocks** below)
- `app/api/games/[league]/[event]/` (GET) — public, same-origin, and only for a game in `sports_scores` (a known game is cached 1h, an unknown id is a 404 and never cached), so it is not a free ESPN proxy. ESPN's free, keyless, unofficial game summary (`site.api.espn.com/…/summary?event=`) trimmed by `lib/espn-summary.ts` from ~1MB to a few KB, shared across users for 10s (`unstable_cache`; ESPN itself sends `max-age=10`). League slug must be in `LEAGUES`, event id digits only; an ESPN failure is a 502 (404 when ESPN has no such game). Backs /scroll's Games cards (2026-12-09)

- `app/api/widget/` (GET) — the feed of the "Info Agg Scores" iPhone Home Screen widget: one account's favorite teams' games and favorite stocks' quotes, plus the latest headlines. Public by design, since a widget cannot sign in; it only ever answers for the account in `WIDGET_USER_ID`. The JSON shape is a contract with the widget (comment at the top of the route); cached 60s (`lib/windowed-cache.ts`), tag `etl-data`

**Supabase client pattern:**
- `lib/supabase/server.ts` — Server Components and Route Handlers (cookie-based auth)
- `lib/supabase/client.ts` — Client Components
- `lib/supabase/proxy.ts` — Session refresh (`proxy.ts` at repo root runs on matched routes). Signed out on a `PRIVATE_PREFIXES` path (`/dashboard`, `/profile`) it redirects to `/auth/login?next=<path>` (path only, and only when `isSafeAuthNextPath` allows it), so sign-in returns to the page asked for
- `lib/supabase/service-role.ts` — Service-role client (bypasses RLS) used by routes like `/api/auth/invite`
- `lib/supabase/public-client.ts` — Targets the `public` schema (not `info_agg`) for RPCs such as `is_super_admin()`
- All `info_agg`-schema clients target it via `db: { schema: "info_agg" }`, not `public`
- `proxy.ts` runs on matched requests to refresh sessions

**UI:**
- shadcn/ui components in `components/ui/` (button, dropdown-menu)
- Custom components in `components/` (news ticker, theme switcher, auth forms, etc.)
- `components/auth/auth-ui.tsx` — the panel/field/submit primitives every auth screen is built from, in the site's own hairline-and-mono language rather than stock shadcn Cards
- `components/thumb-image.tsx` — every third-party thumbnail goes through this (see **Thumbnails** below)
- `lib/brand.ts` — `LOGO_SRC`, the app mark shared by the public masthead and the auth screens. It is the same file the installed PWA uses as its home-screen icon, which is the point: the icon you tap and the header you land in should agree
- Tailwind CSS with CSS variable-based theming; `next-themes` for dark/light mode
- Geist Sans font loaded from local `node_modules/geist`. The auth screens are deliberately Georgia + system mono, so Chrome reports Geist's preloads as unused on those routes — cosmetic, not a bug

**Auth form conventions (`components/*-form.tsx`)**

Credential inputs must carry **both `name` and `autoComplete`** — `username` /
`current-password` on login, `new-password` on sign-up and password change.
Safari and Chrome key AutoFill off those attributes, and the forms originally
shipped with only an `id`, so the iOS keychain suggestion silently stopped
appearing. `UpdatePasswordForm` additionally renders a hidden read-only
`username` input (its two callers pass the address in) because a lone password
field gives the manager nothing to attach a *save* to.

Input text and placeholder share one size (`text-[12px]`) so a field does not
change scale as you type into it. This is a knowing trade-off: **iOS Safari
zooms the page on focus for any input under 16px.** The 16px alternative needed
the placeholder shrunk separately, which read as two type scales in one control.
The zoom is suppressed by `maximumScale: 1` in the `viewport` export in
`app/layout.tsx` — the two settings only make sense together, so **do not raise
the input size or drop the viewport cap without reconsidering the other**. On
iOS 10+ the cap is honoured for automatic focus zoom but the user can still
pinch past it; Chrome on Android does enforce it, capping pinch-zoom at 1x.

**Login is a native form POST, and that is load-bearing.**
`components/login-form.tsx` submits to `app/auth/sign-in/route.ts` with a plain
`method="post"` — no `preventDefault`, no XHR, and deliberately **not** a server
action, because React intercepts a server-action submit with fetch and produces
no navigation at all. Two things depend on the navigation being real:

- iOS only offers **Save Password** when it sees a username+password form
  submitted and then a navigation. The original client-side flow did
  `preventDefault` → XHR → `router.push()`, so iOS never observed a login, never
  saved a credential, and AutoFill in the installed PWA therefore had nothing to
  offer even though the markup was correct.
- The session cookie is set here as a real `Set-Cookie`, so it escapes WebKit's
  7-day cap on script-written cookies at the moment the session is created,
  rather than waiting for the proxy to slide it.

The login inputs are **uncontrolled** for the same reason: a password manager
fills a field by setting its value directly, and a controlled React input is the
classic way that fill gets reverted on the next render.

(An earlier revision of this file claimed PWA AutoFill was an unfixable WKWebView
platform limitation. That was wrong — it generalised from reports about *native
apps embedding* WKWebView, which do need an Associated Domains entitlement. A
home-screen web app is first-party web content and can autofill.)

**Sessions in the iOS home-screen PWA**

An installed home-screen web app has its own cookie jar, separate from Safari's,
so a sign-in in one never carries to the other and an emailed reset link (which
opens in Safari) does not reach the PWA's session. That part is inherent to iOS.

The part that was ours: `@supabase/ssr`'s browser client writes the auth cookie
with `document.cookie` asking for 400 days, and WebKit caps anything written
from script at **7 days**. Supabase only emits a real (uncapped) `Set-Cookie`
from `setAll`, i.e. when it actually rotates tokens — so a PWA opened briefly
and often could live on nothing but the 7-day script cookie and then lose it.
`auth.sessions` showed it: mobile rows with `refreshed_at` NULL and one unused
refresh token each.

`lib/supabase/proxy.ts` now does a **sliding re-issue** — on an authenticated
request that did *not* rotate, it re-sends the auth cookies the browser just
sent, unchanged, as a server `Set-Cookie`. Constraints that make it safe, and
that any edit here must preserve:

- Only `sb-*-auth-token[.N]`. The PKCE `-code-verifier` is deliberately excluded
  from the regex — it is meant to be short-lived.
- Only when `rotated` is false. Supabase's own values always win.
- Only when there are valid claims. An invalid token gets Supabase's `Max-Age=0`
  clearing cookie instead, which is the behaviour to keep.
- `SESSION_COOKIE_OPTIONS` mirrors @supabase/ssr's unexported
  `DEFAULT_COOKIE_OPTIONS`. **Keep `path` in step with it**: the browser keys a
  cookie on (name, domain, path), so a different path silently creates a second
  cookie beside the real one instead of replacing it. `secure` is ours, added
  only over HTTPS so local http dev still works.

This changes only how long the *browser* keeps the credential, never whether it
works — validity is still decided at Supabase. Which is worth knowing, because
`not_after` is NULL on every row: there is **no session timebox or inactivity
timeout configured**, so sessions now really do last. The lever for an actual
ceiling is Supabase → Auth → Sessions, server-side.

The first cookie after sign-in is now server-set too — see the login route
above — so the proxy's sliding re-issue covers the ongoing case rather than
having to rescue a 7-day cookie created at sign-in.

**Thumbnails**

Thumbnail URLs are third-party and frozen into the database at ETL time, so they
rot — the row keeps a URL that no longer serves a picture. `{url && <img/>}`
guards only the NULL column. `components/thumb-image.tsx` also covers `onError`
**and** YouTube's grey "no thumbnail" tile, which arrives with a **200** and is
identifiable only by coming back 120px wide whatever size was requested.
`default.jpg` is excluded from that test: it is legitimately 120x90 and is the
last entry in `src/api/media/youtube.py`'s preference list, so without the
exclusion every video that only had a `default` thumbnail would be hidden.

**Push notifications** (`/profile` → Notifications). The two AI briefings
notify opted-in users each morning. Delivery is NOT in this repo: Web Push for
every app on this Supabase project runs through a shared platform layer — the
`notify` schema and the `notify-dispatch` Edge Function — kept in the
**cmf-tracker** repo (`docs/notifications.md` there is the reference).
`supabase/13_notifications.sql` plugs info_agg in: a trigger on
`misc_content` (kind `summary`, payload changed) enqueues `summary.day` /
`summary.week` for the next waking moment in New York — the ~6am ET daily run
arrives at 7:00, a briefing written after 9pm waits for the morning, and a
Monday's two share one notification. Browser half: `public/sw.js` (push and
click only — **no fetch handler**, so it can never serve a stale page;
excluded from the proxy matcher), `lib/push.ts` (its `VAPID_PUBLIC_KEY` must
match cmf-tracker's), `components/notification-settings.tsx`. A subscription
is per device; topic preferences are per person. iOS only delivers to a
Home Screen web app (16.4+), and the settings say so.

**Tracked stocks.** Any signed-in user can add a US ticker from `/profile`'s Favorites
search: a result the ETL doesn't quote yet shows **Add**. `lib/tracked-stocks.ts`
`addTrackedStock()` is the one add path (the track route and the detail page's Favorite button
both call it): validate with Finnhub (`lib/finnhub.ts`: quote + profile2, US symbols without dots),
upsert the `stocks` row, then track and favorite it in one transaction (the
`info_agg.track_and_favorite` RPC), then write the first quote, all through the service role with
`.schema("info_agg")`. Rules live in the database: the global cap of 10
(`TRACKED_STOCKS_CAP`, mirrored in `lib/tracked-stocks-shared.ts`, `src/api/run_etl.py` and the
SQL trigger; a test checks they agree) and auto-untrack when the last favorite goes. Both ETL
orchestrators quote baskets + tracked through `run_etl.market_universe()`. `is_core` still means
"in `baskets.json`", so tracked stocks show in Favorites, `/markets` and `/markets/[ticker]`,
not the briefing movers; the home Stocks panel adds only the viewer's own favorited ones. Cap reasoning: `src/api/docs/RATE_LIMITS.md`.

### Python ETL (`src/api/`)

Orchestrator: `src/api/run_etl.py` — runs the five fetch-domain ETL pipelines (sports, markets, news, media, misc) **in parallel** (`ThreadPoolExecutor`), which is what the <60s requirement above depends on. `run_quick_refresh.py` is the tiered intraday counterpart (Tier A and Tier B, dispatched from `vercel.json` slots — no backfill, no daily API budget spent on Tier A); `run_test.py` dry-run-tests one sample call per Finnhub/FMP/Frankfurter/FRED/ESPN endpoint and two NYT RSS feeds with no DB writes; `backfill_scores.py` is the standalone recovery tool for historical ESPN scores. The sixth
domain, `summary/`, runs sequentially after the parallel block because it reads what the others wrote.

Each domain follows the same pattern:
- `{domain}/<source>.py` — one fetcher module per upstream, named for it (`sports/espn.py`, `news/nyt.py`, `markets/finnhub.py`, `summary/gemini.py`, …)
- `{domain}/{domain}_db_helper.py` — upserts into Supabase using service role key
- Shared plumbing (logging, rate limiters, circuit breaker, `chunked_upsert`) lives in `src/api/etl_lib.py`; schema lives in the unified `supabase/` files

**Domain → data sources:**
- `sports/` → ESPN API (scores + news for NFL, NBA, NHL, MLB, EPL, etc.)
- `markets/` → Finnhub API (daily quotes, company news, market news) + FMP API (commodity quotes, treasury/econ) + **FRED** (real GDP, series `GDPC1` — keyless CSV export; FMP stopped serving `realGDP`) + **Frankfurter** (forex — keyless ECB reference rates, all 10 pairs in one request; replaced 10 FMP calls per intraday Tier B run, cutting Tier B's FMP use from 78 to 18 calls/day. Trade-off: ECB publishes once per business day, so forex no longer moves intraday)
- `news/` → NYT public RSS: 8 section feeds (`us, world, opinion, business, realestate, science, technology, arts`; no `insider`, which has no feed) plus `MostViewed`, keyless, one `nyt:rss` breaker, written MostViewed first and insert-only so section feeds set the slug and MostViewed never relabels a row (one exception, live-blog labels, below). MostViewed items take their section from the URL path. `published_at` is written on insert only and held to the URL's dateline (RSS `pubDate` is the last-update time). Live blogs' pinned posts titled only "Here's the latest." never reach the table under that title (Iain, 2026-12-22: "label or hide"): `resolve_generic_titles` runs once all feeds are in, drops one when the run's feeds hold a real headline from the same live blog, else writes one row per live blog titled from the URL's topic slug, linked to the blog's main page and insert-only so it never overwrites a stored headline, else skips it. A later real headline for that main page replaces the label: a section feed's through its normal upsert, a MostViewed one through an update of title and abstract (not section) that matches only while the stored title is still the label. RSS terms allow personal, non-commercial news-reader use; NYT can revoke them, and BBC RSS is the standby (`docs/nyt-api-replacement-plan.md`). NewsAPI is not used anywhere in this codebase
- `media/` → YouTube Data API (trending videos). Spotify (playlists, Top Podcasts) is live-embedded on the frontend with no fetcher. Reddit was removed.
- `misc/` → six feeds behind one domain (all single-call except weather, which is one call per city): Visual Crossing (weather, 6 cities — one call each), Calendarific (US holidays), REST Countries v5 (country of the day, rotating), Wikipedia REST (random summary + On This Day), Merriam-Webster RSS (word of the day), uselessfacts. All land in `misc_content` as JSONB; each source degrades independently, and the domain never fails the run
- `summary/` → Google Gemini (AI briefings: "Summary of the Day" and "Summary of the Week"). The only
  domain with **no upstream of its own** — it summarises the rows the other five just wrote, which is
  why `run_full_etl` calls it **sequentially after** the parallel block instead of inside it. Running
  it in parallel would summarise yesterday's data. Everything the model may assert is supplied in a
  context bundle built from the database, and the forward-looking half of the daily card is grounded
  in the only forward-looking rows the schema holds (scheduled games, upcoming holidays) plus
  unresolved threads in stories already in the bundle. Both briefings are freshness-gated — the daily
  on the Eastern calendar day, the weekly on the ISO week — so a re-dispatched run costs no
  generation, and any failure leaves the previous briefing in place rather than emptying the card.
  `--force-summary` skips both gates. **Citations:** every citable CONTEXT row (news, market news,
  movers, finished and scheduled games; not holidays) gets an integer `id`; URLs never go into the
  prompt. The schema makes each item/bullet return `cites: int[]`, and `_resolve_citations` drops
  unknown ids, caps 3 per item, renumbers by first appearance and stores
  `sources: [{n, title, url, kind, outlet}]` in the payload. Movers link to `/markets/{ticker}`,
  games to the ESPN gamecast. The headline is never cited (it is the push body)
- `archive/` — retired scripts kept for reference, not run by anything (`run_db_seed.py`, `seed.py`, `av_seed.py`, `generate_snippets.py`, plus old schema docs)

Python venv: `_agg_venv/` (at repo root). Dependencies: `requirements.txt` (repo root).

### Supabase Database (`supabase/`)

All tables live in the `info_agg` schema. Apply migrations in order:
1. `01_schema.sql` — creates `info_agg` schema, grants, `set_updated_at()` trigger function, and retention (`cleanup_daily()`)
2. `02_tables.sql` — all table definitions + seed data for `leagues`, including `etl_runs`
3. `03_rls.sql` — Row Level Security policies
4. `04_indexes.sql` — performance indexes
5. `05_prune.sql` — drops the legacy `user_role` enum + unused indexes (idempotent)
6. `06_user_prefs.sql` — watchlist tables (`watchlist_stocks`, `watchlist_teams`, and `watchlist_leagues`, dropped in `14`) + `user_home_prefs`
7. `07_grants.sql` — explicit `INSERT/UPDATE/DELETE` grants for the tables `06` creates (RLS alone isn't enough — see comment in the file; Postgres checks table-level privileges before RLS runs)
8. `08_watchlist_podcasts.sql` — `watchlist_podcasts` (favorited Spotify shows) + its own grants
9. `09_security_hardening.sql` — anon least-privilege pass: scrubs API keys leaked into `etl_runs`,
   restricts `etl_runs` to three health columns for `anon` (full row = `super_admin` only), drops
   anon's unused SELECT on the `watchlist_*`/`user_home_prefs` tables, and removes the
   `ALTER DEFAULT PRIVILEGES … GRANT SELECT TO anon` in `01` that made every new `info_agg` table
   world-readable by default. **New public tables now need an explicit `GRANT SELECT`.**
10. `10_misc_content.sql` — `misc_content`, the single JSONB-payload table behind the six almanac
   cards (weather, holidays, country, word, Wikipedia, fact), keyed on `(kind, key)`, plus its
   index, RLS policy and the explicit `GRANT SELECT` that `09` now requires. One table rather than
   six: the feeds are small, display-only and read whole, with no joins or cross-row filters. The
   payload shape is enforced in `lib/misc-content.ts`, not by Postgres.

11. `11_ai_summaries.sql` — widens `misc_content`'s `kind` CHECK to allow `'summary'`, the two AI
   briefing rows (keys `day` and `week`). No new table: same small, display-only, read-whole shape
   that `10` was built for. Index, RLS policy and grant are table-wide and already cover it. The
   payload shape is enforced in `lib/ai-summary-parse.ts` (pure, tested; `lib/ai-summary.ts` fetches).
   Citations (`cites`, `sources`) live in the same JSONB, so they needed no migration.
12. `12_news_churn.sql` — `suppress_redundant_updates_trigger()` on the five news tables, so a
   re-fetched story that hasn't changed writes nothing (no-op upserts had bloated their indexes
   5–10x). A suppressed row is missing from `RETURNING`, which is why `chunked_upsert` uses
   `return=minimal` and counts the batch — **don't switch it back to counting `resp.data`**, or an
   unchanged feed reads as "wrote 0" and fails the run-status checks. `company_news` is also
   written insert-or-skip (`ignore_duplicates=True`).
13. `13_notifications.sql` — morning push notifications for the briefings. Requires the shared
   `notify` platform from cmf-tracker to be applied first; see **Push notifications** above.
14. `14_prune_unused.sql` — drops four tables nothing reads or writes any more: `news_sentiment`
   (Alpha Vantage `NEWS_SENTIMENT` went premium), `etf_holdings` and `etf_sectors` (the ETFdb
   scraper was retired) and `watchlist_leagues` (its UI was already gone). Recreates
   `cleanup_daily()` without `p_sentiment_days`, keeping its `service_role`-only grant.

15. `15_tracked_stocks.sql` — `tracked_stocks` (user-added tickers; anon/authenticated may
   SELECT only `stock_id, added_at`, writes service-role only), a BEFORE INSERT cap trigger (10,
   advisory lock), the service-role-only `track_and_favorite(p_stock, p_user)` RPC,
   an AFTER DELETE trigger on `watchlist_stocks` that untracks a non-basket stock when its last
   favorite goes, and the `watchlist_stocks` policies rewritten with `(select auth.uid())`.
16. `16_generic_live_titles.sql` — one-off data cleanup of the stored "Here's the latest." rows by
   the ETL's own rule (see `news/` above). No schema change; run it after that ETL code is live.
17. `17_tracked_stocks_per_person.sql` — `track_and_favorite` also holds each person to 3 tracked stocks
   (`TRACKED_STOCKS_PER_PERSON`), so one account can't take all 10 slots.
18. `18_watchlist_stocks_no_update.sql` — takes UPDATE on `watchlist_stocks` away from `authenticated`: favorites
   are only added or removed, so a favorite can't be repointed to dodge the per-person limit.

> This Supabase project is shared with other apps, separated by schema. Keep `info_agg` migrations
> scoped to `info_agg` — do not modify `public` or another app's schema from this repo.

**Key tables:**
- Sports: `leagues`, `sports_news`, `sports_scores`, `sports_standings`
- Markets: `stocks`, `stock_quotes`, `company_news`, `market_news`, `economic_indicators`
- News: `news_articles`
- Media: `youtube_videos` (Spotify playlists/podcasts are embedded, not stored)
- Misc: `misc_content` — one JSONB row per (kind, key) for all six almanac cards, plus the two
  AI briefings at `('summary','day')` and `('summary','week')`
- User prefs: `watchlist_stocks`, `watchlist_teams`, `watchlist_podcasts`, `user_home_prefs`
- Tracked: `tracked_stocks` — US tickers users added beyond `baskets.json` (cap 10)
- Ops: `etl_runs` — one row per ETL run (status, tier, timing, per-domain stats/errors), read by `/dashboard`

The ETL uses `SUPABASE_SERVICE_ROLE_KEY` with `ClientOptions(schema='info_agg')` for writes. The frontend uses the publishable key targeting the same schema.

### Sharing `info_agg` data with another app in this project

This Supabase project is shared by several apps, separated by schema. The 11
`info_agg` data tables (`stocks`, `stock_quotes`, `sports_*`, `*_news`,
`news_articles`, `economic_indicators`, `youtube_videos`, `leagues`) are already `SELECT`-able by `anon` and
`authenticated` — this is a public site, so reading them from another schema
adds **no new exposure**. Access is granted per table, so the restricted ones
stay restricted: `watchlist_*` and `user_home_prefs` are owner-scoped by RLS,
and `etl_runs` exposes only `status/started_at/finished_at` to `anon`.

Two ways to consume them:

1. **Point a client at the schema.** No DB changes: the other app creates a
   Supabase client with `db: { schema: "info_agg" }` (or sends
   `Accept-Profile: info_agg`). A client targets one schema at a time — this
   repo already does this, with `createClient()` on `info_agg` and
   `createPublicClient()` on `public`.

2. **Wrap them in views in the consuming schema**, if that app wants its own
   naming or a narrowed subset.

**If you use views, `security_invoker = true` is mandatory and is NOT the
default.** A plain `CREATE VIEW` runs as its owner and silently bypasses the
base table's RLS — verified: a definer view over `watchlist_stocks` returned
another user's row to a roleless caller, while the invoker view returned zero.

```sql
CREATE SCHEMA IF NOT EXISTS newapp;
GRANT USAGE ON SCHEMA newapp TO anon, authenticated;

CREATE VIEW newapp.tickers WITH (security_invoker = true) AS
  SELECT ticker, name, exchange FROM info_agg.stocks;

GRANT SELECT ON newapp.tickers TO anon, authenticated;
```

Checklist for the consuming schema:

- Add the schema to **Supabase → Settings → API → Exposed schemas**, or
  PostgREST will not serve it.
- Keep it **read-only** against `info_agg`. The ETL owns those tables and
  writes via `service_role`; never grant another app write access to them.
- Share only the public data tables. Cross-app access to `watchlist_*` /
  `user_home_prefs` is a deliberate design decision, not a default.
- Grant to `authenticated` (or gate on `has_project_role`) rather than `anon`
  for anything that should not be world-readable. **Note:** signup is open and
  auto-confirms, so `authenticated` means "anyone who registered" — it is not
  by itself an authorization boundary.
- Foreign keys across schemas work normally: a new app's tables can reference
  `info_agg.stocks(id)` directly.
- Because `09` removed the schema-wide default `GRANT SELECT`, a **new** shared
  table added to `info_agg` is unreadable until you `GRANT SELECT` on it
  explicitly. That is intended.

### Adding a New Data Source

1. Create `src/api/{domain}/<source>.py` (the fetcher) and `{domain}_db_helper.py`
2. Add a new table to `supabase/02_tables.sql` and corresponding RLS/indexes
3. Add a `run_{domain}_etl()` function in `src/api/run_etl.py`
4. Add a new route under `app/(public)/{domain}/page.tsx` and update the `NAV_LINKS` in `app/(public)/layout.tsx`
5. If its rows belong in `/scroll`, map them into a category there: a query in `lib/scroll/queries.ts` (windowed, keyset-paged), a normaliser and seen key in `lib/scroll/items.ts` / `lib/scroll/seen.ts`, and a card in `components/scroll/scroll-cards.tsx`

## UI Work

Before building or changing any UI, load the `ui-composition` skill. A screen is one
composition: look at the whole page and its neighbors first, place controls by relationship,
keep table and grid structure fixed across states, and design every state and context. After
building, render the whole page (phone and desktop, both themes), flip every control, and
report anything changed outside the request. `DESIGN.md` overrides the skill; departures are
recorded under "Deviations" in `DESIGN.md` and are not to be "fixed".

## Home-Screen Icon
- **Home-screen icon** (2026-11-20): `app/apple-icon.png` and `public/apple-touch-icon.png` is "Stacked Paper" (v3), picked in the cross-app icon refresh and rendered from HTML (app-stack `ios-pwa/references/icon-depth.md`). Its source and the previous icon (`original/`) live in git-ignored `icon-refresh/`.
