# news_db_helper.py
#
# Author: IM
# Company: Scouts Consulting Group
# Date: 2026-03-04
# Description: Helper functions to insert news data into Supabase database

from typing import Callable, Dict, List, Optional, Any, Set, Tuple
from supabase import create_client, Client
from supabase import ClientOptions

import sys
import os

from dotenv import load_dotenv
load_dotenv()

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

_PARENT = os.path.dirname(_HERE)
if _PARENT not in sys.path:
    sys.path.insert(0, _PARENT)
from etl_lib import chunked_upsert, db_call, run_deadline

try:
    from .nyt import (
        fetch_nyt_rss, live_blog_label, live_blog_url, resolve_generic_titles,
        NYT_SECTION_FEEDS, NYT_MOST_VIEWED_FEED,
    )
except ImportError:
    from nyt import (
        fetch_nyt_rss, live_blog_label, live_blog_url, resolve_generic_titles,
        NYT_SECTION_FEEDS, NYT_MOST_VIEWED_FEED,
    )


def get_supabase_client() -> Client:
    """Create and return a Supabase client."""
    supabase_url = os.getenv('NEXT_PUBLIC_SUPABASE_URL')
    supabase_key = os.getenv('SUPABASE_SERVICE_ROLE_KEY')

    if not supabase_url or not supabase_key:
        raise ValueError("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set")

    if ClientOptions is not None:
        return create_client(supabase_url, supabase_key, options=ClientOptions(schema='info_agg'))
    return create_client(supabase_url, supabase_key)


# URLs per `in.(...)` lookup; keeps the GET's query string well short of
# PostgREST's URL limit with NYT's ~100-character article URLs.
_EXISTING_URL_CHUNK = 50


def _existing_urls(
    supabase: Client, urls: List[str], errors: Optional[List[str]] = None
) -> Optional[Set[str]]:
    """The subset of `urls` already in news_articles, or None if the lookup failed."""
    found: Set[str] = set()
    try:
        for i in range(0, len(urls), _EXISTING_URL_CHUNK):
            chunk = urls[i:i + _EXISTING_URL_CHUNK]
            resp = db_call(
                lambda: supabase.table('news_articles').select('url').in_('url', chunk).execute(),
                f'news_articles url lookup ({len(chunk)} urls)',
            )
            found.update(r['url'] for r in (getattr(resp, 'data', None) or []) if r.get('url'))
    except Exception as e:
        if errors is not None:
            errors.append(f"news_articles url lookup failed: {e}")
        return None
    return found


def _replace_live_blog_labels(
    supabase: Client, records: List[Dict[str, Any]], errors: Optional[List[str]] = None
) -> None:
    """Give a stored slug label the real headline an insert-only item carries.

    `resolve_generic_titles` can store a live blog's main page under a label
    made from its URL. When the real headline then arrives only through
    MostViewed, insert-only would discard it. The update matches the stored
    title against that label, so a row with any other title is left alone, and
    it never touches `section`.
    """
    for r in records:
        label = live_blog_label(r['url'])
        # Main pages only: a label is never stored at a post's URL.
        if label is None or r['title'] == label or live_blog_url(r['url']) != r['url']:
            continue
        values = {'title': r['title']}
        if r['abstract']:
            values['abstract'] = r['abstract']
        try:
            db_call(
                lambda: supabase.table('news_articles').update(values)
                .eq('url', r['url']).eq('title', label).execute(),
                'news_articles live blog label update',
            )
        except Exception as e:
            if errors is not None:
                errors.append(f"news_articles live blog label update failed: {e}")


def insert_nyt_articles(
    supabase: Client,
    articles: List[Dict[str, Any]],
    source: str = 'nyt',
    errors: Optional[List[str]] = None,
    insert_only: bool = False,
) -> int:
    """
    Batch-upsert article records into the news_articles table, keyed on `url`.

    `published_at` is written on insert only: a row that already exists keeps
    the time it was first stored, because RSS `pubDate` moves forward every
    time a live story is updated (see nyt._published_at).

    Args:
        supabase: Supabase client instance
        articles: article dicts from an adapter (fetch_nyt_rss's shape)
        source: value for the `source` column ('nyt')
        insert_only: skip URLs already stored instead of updating them. For
                MostViewed, whose URL-derived section must never relabel a
                row a section feed already set. One exception: a live blog's
                slug label gives way to its real headline
                (_replace_live_blog_labels).

    Returns:
        Number of articles that landed: inserted, updated, or (insert_only)
        already present and left alone, the same way chunked_upsert counts a
        no-op update the churn trigger suppressed.
    """
    records = []
    seen: set = set()
    for article in articles or []:
        url = article.get('url')
        title = article.get('title')
        if not url or not title:
            continue
        # The same story can sit in several feeds; a batch upsert errors if a
        # URL appears twice in one command. First occurrence wins.
        if url in seen:
            continue
        seen.add(url)
        records.append({
            'source': source,
            'section': article.get('section'),
            'title': title,
            'abstract': article.get('abstract'),
            'byline': article.get('byline'),
            'url': url,
            'image_url': article.get('image_url'),
            'published_at': article.get('published_at'),
        })

    if not records:
        return 0

    existing = _existing_urls(supabase, [r['url'] for r in records], errors)
    if existing is None:
        # Lookup failed: fall back to one write. published_at is still held to
        # the URL dateline by the parser; insert_only falls back to the DB's
        # ON CONFLICT DO NOTHING, which counts inserts only.
        return chunked_upsert(
            supabase, 'news_articles', records, on_conflict='url', errors=errors,
            ignore_duplicates=insert_only,
        )

    new = [r for r in records if r['url'] not in existing]
    old = [r for r in records if r['url'] in existing]
    written = chunked_upsert(
        supabase, 'news_articles', new, on_conflict='url', errors=errors
    )
    if insert_only:
        _replace_live_blog_labels(supabase, old, errors)
        return written + len(old)
    # A bulk upsert needs one key set per batch, so existing rows go in their
    # own write, without published_at; a merge leaves unlisted columns alone.
    old = [{k: v for k, v in r.items() if k != 'published_at'} for r in old]
    written += chunked_upsert(
        supabase, 'news_articles', old, on_conflict='url', errors=errors
    )
    return written


# ── Source adapters ───────────────────────────────────────────────────────────
# An adapter fetches one outlet and returns (popular, sections): the
# most-popular items (written insert-only; NYT's labelled live blogs ride along,
# see nyt.resolve_generic_titles) and the per-section items, each already in the row shape
# insert_nyt_articles writes. `NEWS_SOURCE` picks one for the whole run; there
# is no mid-run failover, because mixing outlets would break the home page's
# `source='nyt'` filter. Only NYT RSS exists today; a BBC adapter gets built
# if and when NYT RSS dies (docs/nyt-api-replacement-plan.md).

def _collect_nyt_rss(
    sections: List[str], errors: List[str]
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    popular: List[Dict[str, Any]] = []
    by_section: List[Dict[str, Any]] = []

    # 9 keyless feeds at ~1s spacing fit the run budget sequentially.
    feeds: List[Tuple[Optional[str], str]] = [(None, NYT_MOST_VIEWED_FEED)]
    for slug in sections:
        feed = NYT_SECTION_FEEDS.get(slug)
        if feed is None:
            errors.append(f"NYT section {slug} has no RSS feed; skipped")
            continue
        feeds.append((slug, feed))

    for i, (slug, feed) in enumerate(feeds):
        # A dead host costs a connect-retry cycle per attempt, so stop starting
        # new feeds once the run budget is spent.
        if run_deadline.expired():
            errors.append(run_deadline.skip_note('NYT feed(s)', len(feeds) - i))
            break
        try:
            items = fetch_nyt_rss(feed, section=slug, errors=errors)
        except Exception as e:
            errors.append(f"NYT feed {feed} failed: {e}")
            continue
        if items:
            (popular if slug is None else by_section).extend(items)

    return resolve_generic_titles(popular, by_section)


NEWS_ADAPTERS: Dict[str, Callable[[List[str], List[str]],
                                  Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]]] = {
    'nyt': _collect_nyt_rss,
}


def news_source() -> str:
    return (os.getenv('NEWS_SOURCE') or 'nyt').strip().lower()


def sync_nyt_data(supabase: Client, sections: List[str]) -> Dict[str, Any]:
    """
    Sync the configured news source (`NEWS_SOURCE`, default 'nyt') to the database.

    Args:
        supabase: Supabase client instance
        sections: section slugs to fetch (run_etl.DEFAULT_NYT_SECTIONS)

    Returns:
        Dictionary with sync statistics
    """
    stats: Dict[str, Any] = {
        'sections_processed': 0,
        'articles_pending': 0,
        'articles_inserted': 0,
        'errors': [],
    }

    source = news_source()
    adapter = NEWS_ADAPTERS.get(source)
    if adapter is None:
        raise ValueError(f"Unknown NEWS_SOURCE '{source}' (known: {', '.join(NEWS_ADAPTERS)})")

    popular, by_section = adapter(sections, stats['errors'])

    stats['sections_processed'] = len(sections)
    # What the source actually handed back, before any write. Lets a caller
    # tell a total outage (0 pending) from a dead upsert (pending > 0, 0
    # inserted); `articles_inserted == 0` alone cannot distinguish them.
    stats['articles_pending'] = len(popular) + len(by_section)

    # Most popular FIRST and insert-only, sections SECOND, so a URL in both
    # ends up with the section feed's slug, and a story that later drops out
    # of its section feed but stays in MostViewed is not relabelled from its
    # URL path (technology -> business) on the next run.
    if popular:
        stats['articles_inserted'] += insert_nyt_articles(
            supabase, popular, source=source, errors=stats['errors'],
            insert_only=True,
        )
    if by_section:
        stats['articles_inserted'] += insert_nyt_articles(
            supabase, by_section, source=source, errors=stats['errors']
        )

    return stats


if __name__ == "__main__":
    print("=" * 60)
    print("Syncing news data to database...")
    print("=" * 60)

    try:
        from nyt import NYT_SECTIONS
        supabase = get_supabase_client()

        print(f"\n--- Syncing {news_source()} ---")
        news_stats = sync_nyt_data(supabase, sections=NYT_SECTIONS)
        print("\nSync Complete:")
        print(f"  Sections processed: {news_stats['sections_processed']}")
        print(f"  Articles pending: {news_stats['articles_pending']}")
        print(f"  Articles inserted: {news_stats['articles_inserted']}")

        if news_stats.get('errors'):
            print("\nErrors encountered:")
            for error in news_stats['errors']:
                print(f"  - {error}")

    except Exception as e:
        print(f"Fatal error: {e}")
