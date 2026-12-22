# NYT API Replacement Plan

Decision doc, 2026-12-08. Constraints: free sources only, NYT preferred if viable, both home cards (`nyt` Top Stories, `nyt_more` More Headlines) keep working.

## Decisions (Iain, 2026-12-08)

- **Source:** Option A, NYT RSS.
- **Access:** the site stays public. NYT headlines do not move behind sign-in.
- **`insider`:** dropped. No replacement feed.
- **Gemini summaries:** keep as today; NYT abstracts still go to Gemini.
- **Video items:** skipped (`/video/` URLs carry no feed image).
- **"Here's the latest." live-blog posts** (Iain, 2026-12-22): dropped when the run's feeds hold a real headline from the same live blog, otherwise titled from the link's topic, one per live blog, otherwise skipped.
- **API-era rows** (title-case sections, `insider`): left to age out under the 30-day retention.

**Status (2026-12-08):** Migration Steps 1–9 are implemented in the working tree, not committed or pushed. Local live `run_news_etl` ran clean (8 sections, 345 rows, 9.3s, no errors). Still pending: the GitHub-runner read check (step 8, needs a push), and deleting the old keys after the first good run (step 4, Iain's).

## Situation

- **What:** NYT is shutting down its public developer APIs. The stated reason is "to protect its intellectual property from unauthorised use". Existing users were emailed on Fri 2026-12-04.
- **When:** the developer portal has already stopped taking new registrations. Accounts with existing keys are deleted **starting January 4, 2027**, and each key stops working once its account is deleted. Some keys may die a little after Jan 4, but plan on Jan 4.
- **Scope:** the reports say "public APIs" (headlines, article metadata, archive listings) and name no individual API. Top Stories and Most Popular are covered by inference, since every key is being deleted. On 2026-12-08 `api.nytimes.com/svc/topstories/v2` still answered (401 for an invalid key).
- **Replacement:** NYT has announced no public replacement API. The only route offered is to contact NYT for permission or a licence (paid syndication).
- **Website and apps:** unaffected.
- **If we do nothing:** once the keys die, every NYT call returns an error, `sync_nyt_data` writes 0 rows, and `run_news_etl` returns `success: False`. The intraday tiers absorb that as `partial` for one run and fail from the second (`DEGRADE_STREAK['news']=2`). The **daily run is strict**: one news failure marks the whole run `failed` and exits 1. That means a GitHub failure email every morning, and the workflow's post-run cache revalidation is skipped for every domain, not just news.
- **Sources:** Reuters via [Insurance Journal](https://www.insurancejournal.com/news/east/2026/12/07/894726.htm) (2026-12-07), [The Next Web](https://thenextweb.com/news/new-york-times-shuts-apis-unauthorised-use), Analytics Insight, [Dataconomy](https://dataconomy.com/2026/12/08/new-york-times-to-shut-public-apis-over-unauthorized/).

**Not confirmed:**
- No NYT primary notice. developer.nytimes.com blocks fetching, the email text was not retrieved, and all reporting is secondhand from the email Reuters saw.
- The Jan 4 date comes only from that reporting.
- No source says whether RSS is in scope. None of the coverage mentions RSS, which suggests it is not, but NYT has said nothing either way.
- Coverage links the move to NYT's lawsuits against Brave (Nov 2026) and OpenAI/Microsoft. That is media interpretation, not NYT's stated reason.

## What We Use Today

- **Endpoints:** Top Stories `svc/topstories/v2/{section}.json` × 9 sections (`us, world, opinion, business, insider, realestate, science, technology, arts`), plus Most Popular `svc/mostpopular/v2/viewed/7.json` × 1. That is 10 calls per run × 7 runs a day (daily 09:00 UTC plus six tier-B slots) ≈ 70 calls a day over 3 keys.
- **Row written** to `info_agg.news_articles`: `{source:'nyt', section, title, abstract, byline, url, image_url, published_at}`, upserted on `url`. Everything else is parsed and dropped.

| Field | Needed by |
|---|---|
| `url` | Upsert key, every link, home de-duplication, summary citations |
| `title` | Home cards, /news, summaries |
| `section` | Home grouping, order and pill colours (lowercase NYT slugs), `nyt_more` filter, /news chips, summary context |
| `published_at` | Sort order everywhere, summary window, /news date |
| `abstract` | /news row, the main text Gemini sees |
| `byline` | /news only |
| `image_url` | /news thumbnail only |
| `source='nyt'` | Home filter, /news counts and chip, summary outlet label |

- **Not used:** NYT rank, view counts, facets, kicker, captions, short_url, updated_date. Popularity matters only as "which stories are in the most-popular list".
- **Existing bug to fix in passing:** Most Popular rows carry display names (`U.S.`, `Opinion`) instead of slugs. They sort to position 99, get grey pills and never match `NYT_DEEP_SECTIONS`. Most Popular is written second, so it also overwrites `section` and `published_at` (date only, 00:00) on URLs that appear in both feeds.

## Options

### A. NYT RSS feeds (`rss.nytimes.com/services/xml/rss/nyt/{Section}.xml`)

- **What:** NYT's public RSS, separate from the developer API. No key. All feeds were live and current on 2026-12-08.
- **Section map:** `us→US`, `world→World`, `opinion→Opinion`, `business→Business`, `realestate→RealEstate`, `science→Science`, `technology→Technology`, `arts→Arts`. Item counts were US 42, World 57, Opinion 49, Business 50, RealEstate 20, Science 29, Technology 42, Arts 62.
- **Gap, `insider`:** no RSS feed exists for it (42 of today's rows).
- **Most popular:** `MostViewed.xml` (19 items). `MostEmailed` and `MostShared` also exist. Each is a current snapshot with no 1/7/30-day period.
- **Fields:**
  - `title` and `link` → `url`.
  - `description` → `abstract` (one sentence).
  - `dc:creator` → `byline`. Some items read "The New York Times"; Opinion had 39 of 49 filled.
  - `pubDate` → `published_at`, a full timestamp (better than Most Popular's bare date).
  - `media:content` → `image_url`: 1800×1800 `mediumSquareAt3X` JPEGs, on 11/20 items (RealEstate) to 50/57 (World), 18/19 in MostViewed.
  - Category tags (des/org/per/geo/ttl).
- **Gaps:**
  - No `insider`.
  - Images are square, not 3:2. /news crops them with `object-cover` in a 96×80 box, so the shape is fine. The size is not a regression: every image row the API wrote in the last two days is a `superJumbo` original (180 of 189 rows checked on 2026-12-08), so /news already loads multi-megapixel files into that box. Swapping the URL to a smaller NYT rendition would cut the weight, but which rendition names exist for RSS images is untested.
  - More items lack an image than with the API (the API filled 180 of 189 rows, ≈95%, over the last two days).
  - No full text, which we don't use.
- **ToS:**
  - nytimes.com/rss allows "personal use in a news reader or as part of a non-commercial blog" with "proper format and attribution". NYT "reserve[s] the right to require that you cease distributing". Commercial use needs written permission ([nytlicensing.com/contact](https://nytlicensing.com/contact/)). The [RSS terms page](https://static01.nyt.com/services/xml/rss/termsconditions.html) is live.
  - The general ToS §1.1 explicitly covers RSS feeds.
  - NYT has enforced the RSS terms before: in 2010 it had Apple pull the Pulse reader app, which was later restored.
  - **Main risk:** NYT restricts RSS next for the same IP reasons.
- **Untested from CI:** every check above ran from a home connection, where the feeds also answered a `python-requests` User-Agent and no User-Agent at all. The ETL runs on GitHub Actions runners, and ESPN's `site.api` already 403s those datacenter IPs. Whether NYT's CDN serves RSS to a runner is unverified, and it decides whether Option A works at all (see step 8).
- **Effort:** small, about half a day. One fetcher rewrite with stdlib `xml.etree` (already used in `src/api/misc/words.py`, so no new dependency). No schema change and no UI change.
- **Files:** `src/api/news/nyt.py`, `src/api/news/news_db_helper.py`, `src/api/run_etl.py` (`DEFAULT_NYT_SECTIONS`), `src/api/etl_lib.py` (preflight), `.github/workflows/daily-etl.yml`, `.github/workflows/intraday-refresh.yml`, `src/api/run_test.py`.

### B. Guardian Open Platform (free Developer key)

- **What:** the official API, with a registered key (the public `test` key now returns 401). Non-commercial only, up to 1 call/s and 500 calls/day. Includes article text and 1.9M+ items. The often-quoted 12/s and 5,000/day limits are outdated.
- **Section map:** `us-news`, `world`, `commentisfree` (opinion), `business`, `money`, `science`, `technology`, `culture`/`artanddesign`. No real-estate equivalent.
- **Fields:** `show-fields=trailText,thumbnail,byline` gives the abstract, image and byline (standard usage; not tested here).
- **Gaps:**
  - **Images:** the access page lists images only under the commercial key. Whether `thumbnail` comes back on a Developer key is untested.
  - **Popularity:** the `show-most-viewed=true` parameter is used in the Guardian's own frontend (guardian/frontend#26831) but is undocumented and untested.
  - **UI:** needs a section map onto our slugs and new card labels.
- **Budget:** about 9 calls × 7 runs ≈ 63 a day, well under 500.
- **ToS:** clear non-commercial licence. Low risk.
- **Effort:** medium, about 1 to 1.5 days. New fetcher, key secret, section map, card labels, outlet label (`NEWS_OUTLETS`), and a decision on what to do with rows that say `source='nyt'`.
- **Files:** as in A, plus a new `src/api/news/guardian.py`, `app/(public)/page.tsx` (card titles, source filter), `lib/home-sections.ts` (labels only), `src/api/summary/summary_db_helper.py` (`NEWS_OUTLETS`).

### C. BBC News RSS (`feeds.bbci.co.uk/news/...`)

- **What:** free, keyless, live. Every item has a `media:thumbnail` (31/31 Top Stories, 40/40 Science, 62/62 Politics). Sections include world, business, technology, science_and_environment, entertainment_and_arts and politics, plus a US edition (`?edition=us`).
- **Gaps:**
  - No opinion or real-estate section and no most-read feed. These absences were not separately verified.
  - So the `nyt_more` popularity card has no real equivalent.
  - Needs the same section map and label work as B.
- **ToS:** "We encourage the use of BBC News feeds as part of a website". Attribution must read "BBC News" or "bbc.co.uk/news", no BBC logos, and BBC may stop distribution. Low risk.
- **Effort:** medium, similar to B but no key.

### Ruled out

| Source | Why |
|---|---|
| NewsAPI.org free | Development use only; "cannot be used in a staging or production environment". Paid starts at $449/mo |
| GNews free | 12-hour delay, 100 req/day, non-commercial |
| Mediastack free | 100 calls a **month**, delayed |
| Currents free | 250 req/day and commercial use allowed, but no image field listed, and AI summaries need separate terms |
| GDELT DOC 2.0 | No sections, abstracts or popularity |
| Google News RSS | No images, descriptions are link clusters, display terms and datacenter 503 blocking unconfirmed |
| AP / Reuters | No working free official RSS (AP 403, Reuters discontinued in 2020) |
| NPR RSS | No item images, no popularity feed |
| WSJ / WaPo RSS | Paywalled links (WSJ), no images (WaPo), no most-popular feed |

## Recommendation

**Option A: switch the ETL to NYT RSS before January 4, and build the fetch behind a small source adapter so BBC (C) can be swapped in later as a config change.**

Why:
- It keeps NYT, which is your preference, and keeps `source='nyt'`.
- The section slugs, both home cards, `user_home_prefs` keys, pill colours, /news and summaries all work unchanged.
- It is the smallest change and needs no key, so the dead-key problem disappears.
- It fixes the Most Popular section-format bug in passing.
- Its one real risk is that NYT later cuts RSS too. The adapter limits that to a quick swap.

Pick BBC over Guardian as the standby. It needs no key, every item has an image, and its terms are explicit. The Guardian's images and most-viewed on the free key are both unverified.

## Migration Steps

Target: merged and running by about 2026-12-28, leaving a week of overlap before keys start dying.

1. **Done.** **Rewrite the fetcher in `src/api/news/nyt.py`:**
   - Replace `fetch_nyt_top_stories` and `fetch_nyt_most_popular` with `fetch_nyt_rss(feed)`, which GETs `https://rss.nytimes.com/services/xml/rss/nyt/{feed}.xml` through `get_http_session()` with `HTTP_TIMEOUT` and parses with `xml.etree.ElementTree` (namespaces `dc`, `media`).
   - Return `{title, url, abstract, byline, image_url, published_at}`:
     - Read `channel/item` only. The channel itself carries `<link>` elements (`https://www.nytimes.com`, `/section/technology`) that a loose `.//link` search would pick up as articles.
     - `url` comes from `item/link`, with query string and fragment stripped so the upsert key stays stable. Checked 2026-12-08: RSS links are byte-identical to the URLs the API stored (3 of 3 sampled matched existing rows, and no stored NYT URL has a query or fragment), so the cutover updates existing rows instead of duplicating them.
     - `image_url` is the first `media:content[@medium='image']/@url`.
     - `published_at` is parsed from `pubDate` with `email.utils.parsedate_to_datetime`. `pubDate` turned out to be the last-update time, not first publication (267 live items vs API rows: later by >1h on 154, median +2.9h, max +88.9h), so it is held to the URL's YYYY/MM/DD dateline (00:00 New York when it falls on a later day), and the upsert writes `published_at` on insert only.
     - `dc:creator` gets the API's `By ` prefix so stored bylines keep one format.
   - Keep `_nyt_min_interval()` (1s spacing). It is polite for keyless traffic.
   - Keep today's `errors` contract: pass the list in, append every failure to it, and record "NYT feed X returned no articles" when a 200 has no items. Without that, a run that wrote 0 rows reaches `etl_runs` with an empty `errors` array, which is the bug the current `errors` parameter was added to fix.
   - Keep the single retry on a 404 for now. It exists because the API gateway 404'd live sections intermittently. Whether the RSS host does the same is unknown; drop the retry once logs show it never fires.
   - Delete the key helpers: `get_nyt_api_key`, `_nyt_key_label`, `_nyt_is_key_disabled`, `_nyt_disable_key`, `is_nyt_key_disabled`.
   - Set a plain, generic User-Agent on the request.
   - Replace `NYT_SECTIONS` with a slug→feed map that drops `insider`.
2. **Done.** **Breaker and fallback (uses `etl_lib.EndpointBreaker` as-is; no change to `etl_lib` beyond step 4):**
   - Use one breaker id per host, `nyt:rss`, in place of the per-key `nyt:topstories:keyN`. Call `breaker.check` before each feed, `record_success` and `record_failure` around it, and catch `EndpointUnavailable` like today.
   - With the default threshold of 3, a dead host costs 3 failed attempts and then the remaining feeds are skipped for that run. Those attempts are not cheap. A hung read costs the 8s read timeout (the session does not retry reads), so about 24s in all. A refused or unreachable host goes through the session's 3 connect retries with 0/2/4s backoff, roughly 18s per attempt and about 55s in all, which on its own blows the <60s run budget. Keep the `run_deadline.expired()` check before each feed (as the current worker loop does) so a slow failure stops starting new feeds once the budget is spent.
   - Treat HTTP 403, 404 and 410 on a feed as a failure, not "empty". They land in `errors` but do not trip the breaker (`etl_lib.is_host_fault`): a retired feed says nothing about the other eight. A 404 on every feed, an RSS shutdown, still reads as an outage through `articles_pending == 0`.
   - Leave 5xx retries to the session's existing `Retry`.
   - **Fallback:** add `NEWS_SOURCE` (default `nyt`) and route `sync_nyt_data` through it. In this step, build the NYT RSS adapter only; the BBC adapter gets built if and when NYT RSS dies. No automatic mid-run failover, because mixing outlets would break the `source='nyt'` home filter. The existing outage detection gives the signal (see step 3).
3. **Done.** **Orchestration in `src/api/news/news_db_helper.py`:**
   - Delete `get_nyt_api_keys()` and its `raise ValueError("No NYT_API_KEY_* found …")`. If that raise survives while step 4 removes the keys, every run fails at the top of the news domain before any feed is fetched.
   - Drop the 3-key block split and the per-key threads. 9 keyless feeds run sequentially at about 1s each, which fits the run budget. A small thread pool is fine if needed.
   - Write MostViewed **first** and the section feeds **second**, so section rows set the lowercase slug on any URL that appears in both. MostViewed is insert-only (stored URLs are skipped and counted as landed), so a story that leaves its section feed but stays in MostViewed is not relabelled from its URL path (93 of 327 live section-feed items have a URL desk that differs from the feed).
   - For MostViewed-only items, derive `section` from the **first** path segment after the date (`/YYYY/MM/DD/{section}/...`, lowercased) instead of a display name. Checked on 2026-12-08: all 18 MostViewed items followed the pattern. Several have a second level (`us/politics`, `books/review`, `arts/design`), and taking only the first segment keeps the slugs the home cards know. It means `politics` never appears and those stories land under `us`, the same as with Top Stories. MostViewed also carries desks we don't fetch (`movies`, `style`, `nyregion`, `books`); all four are already in `NYT_SECTION_ORDER`, so they sort correctly. Fall back to `None` for any URL that doesn't match (for example `/interactive/...` or `/live/...`).
   - The `NYT_DEEP_SECTIONS` set on the home page includes `politics`, which this produces nowhere; that was already true with the API.
   - Keep the stats keys `sections_processed`, `articles_pending`, `articles_inserted` and `errors`. `run_quick_refresh._is_upstream_outage('news')` (sections attempted, 0 pending), `DEGRADE_STREAK['news']=2` and `lib/etl-runs.ts` then keep working unchanged. An RSS shutdown then fails the intraday run on its second consecutive failure, and fails the daily run (exit 1) the first time, since the daily run does not degrade.
4. **Code and workflow lines done; secret deletion pending (Iain).** **Remove keys:**
   - `src/api/etl_lib.py:518-520`: delete the `NYT_API_KEY_*` preflight warning.
   - `.github/workflows/daily-etl.yml:37-39` and `.github/workflows/intraday-refresh.yml:47-49`: delete the `NYT_API_KEY_1/2/3` lines.
   - Order matters: the code from steps 1–3 must be on `main` before the workflow lines go, and both land in the same push. The workflows run whatever `main` holds, so a merge that hasn't been pushed changes nothing.
   - After the first good run: delete the GitHub secrets `NYT_API_KEY_1/2/3` and any `NYT_API_KEY` in local `.env` and Vercel env.
5. **Done.** **`src/api/run_etl.py`:** set `DEFAULT_NYT_SECTIONS` to the 8 RSS sections (no `insider`), ideally imported from `nyt.py` so the list lives in one place.
6. **Done (no change needed).** **Home labels:**
   - `lib/home-sections.ts`: no change. Keys `nyt` and `nyt_more` and labels "NYT Top Stories" and "NYT More Headlines" stay accurate.
   - Only if you later move to BBC: change the **labels** (and the "NYT —" card titles in `app/(public)/page.tsx` around line 1169), never the keys, or saved `user_home_prefs` layouts are orphaned.
   - No front-end code names the NYT `insider` section. (The `"business insider"` entries in `HUB_CAP_COLORS` and `LABEL_ABBREVS` are the Business Insider outlet in market news, unrelated.) /news builds its chips from the data, so the `insider` chip disappears on its own once those rows age out.
7. **Done.** **Archive and backfill scripts:**
   - RSS has no archive, so there is no backfill path after the cutover.
   - Existing rows age out under the 30-day retention rule, so `/news` and summaries have a full window again 30 days after cutover.
   - Delete the dead NYT code:
     - `src/api/archive/run_db_seed.py` phase 5: it calls `run_news_etl(backfill_days=...)`, which already raises.
     - `src/api/archive/generate_snippets.py`: `fetch_nyt_archive` and `snippet_nyt_top_stories`.
8. **Partly done:** `run_test.py` (16/16 passed locally 2026-12-08, both NYT RSS cases), `__main__` blocks rewritten, new offline `src/api/test_nyt_rss.py` with a saved fixture, and a no-write sync against the live feeds (370 items, ~8s). Pending: the runner dispatch (needs a push) and the live local run with a split-view check. **Tests:**
   - Update `src/api/run_test.py`'s `technology` smoke test to call the RSS fetcher.
   - Rewrite the `__main__` blocks in `nyt.py` and `news_db_helper.py`. Both call the deleted functions, and the second already calls `sync_nyt_data(supabase)` without its required `sections` argument.
   - **Before the cutover, prove a GitHub runner can read the feeds.** Run `run_test.py` (or `--news-only`) once through a manual dispatch of the existing workflow from a branch, and check every feed returned 200 with items. If NYT blocks runner IPs, Option A is dead and BBC moves up the list.
   - Run one local `run_news_etl` against the real Supabase, then check the home cards and /news in the split view.
   - Confirm the news domain still fits inside the <60s full-ETL budget. Expect about 9 feeds at roughly 1s spacing, in parallel with the other domains.
9. **Done.** **Docs:** update the NYT and key references in `CLAUDE.md` (news data source, env vars, Tier B line, and the Archive API footnote), `.env.example`, `README.md` (news line and data-source table), `src/api/README.md` (the `nyt.py` description, the `NYT_API_KEY_1` setup line, the `--tier` row and the data-flow diagram), the comments in `src/api/run_quick_refresh.py` and `.github/workflows/intraday-refresh.yml` that say "NYT top stories", and `src/api/docs/RATE_LIMITS.md`, `RUNBOOK.md`, `EXECUTION_ORDER.md` and `DEDUPLICATION.md`. `docs/IMPROVEMENT_PLAN.md` describes the key-era code and can be left as history.

## Open Questions

All answered 2026-12-08 (see Decisions).

1. **Still open. Behaviour unchanged until Iain decides.** **Gemini summaries of NYT text.** `summary_db_helper` feeds NYT abstracts to Gemini, and NYT's stated reason for the shutdown is unauthorised use of its IP. The RSS terms allow a personal news reader. They don't address AI summarising, and the site is publicly readable. Keep NYT in summaries, or summarise only titles and links?
2. **Answered: keep the site public.** **"Personal use" fit.** The RSS terms cover "personal use in a news reader or as part of a non-commercial blog". The site is non-commercial, but its pages are public and sign-up is open. Is that close enough, or should NYT headlines move behind sign-in?
3. **Answered: dropped.** **`insider`:** drop it (recommended; no feed exists), or replace it with another feed such as `Politics.xml`? `politics` is already in `NYT_DEEP_SECTIONS`.
