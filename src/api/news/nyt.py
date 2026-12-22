# nyt.py
#
# Author: IM
# Company: Scouts Consulting Group
# Date: 2026-03-09
# Description: Fetches New York Times headlines from NYT's public RSS feeds
#       ---> One feed per section plus MostViewed. No API key.
#
# NYT shut down its developer APIs (keys deleted from 2027-01-04), so this
# module reads rss.nytimes.com instead of api.nytimes.com. See
# docs/nyt-api-replacement-plan.md for the decision and its risks.

from typing import Dict, List, Optional, Any, Tuple, Union
from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo
from email.utils import parsedate_to_datetime
from urllib.parse import urlsplit, urlunsplit
import xml.etree.ElementTree as ET
import re
import requests
import os
import sys

_PARENT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _PARENT not in sys.path:
    sys.path.insert(0, _PARENT)
from etl_lib import (
    get_http_session, MinInterval,
    breaker, EndpointUnavailable, HTTP_TIMEOUT, is_host_fault,
)

NYT_RSS_BASE_URL = "https://rss.nytimes.com/services/xml/rss/nyt"

# Section slug (what `news_articles.section` stores and the home cards key on)
# -> RSS feed name. `insider` has no RSS feed and was dropped (Iain, 2026-12-08).
NYT_SECTION_FEEDS: Dict[str, str] = {
    'us': 'US',
    'world': 'World',
    'opinion': 'Opinion',
    'business': 'Business',
    'realestate': 'RealEstate',
    'science': 'Science',
    'technology': 'Technology',
    'arts': 'Arts',
}
NYT_SECTIONS: List[str] = list(NYT_SECTION_FEEDS)

# The `nyt_more` card's popularity source. A current snapshot, no period.
NYT_MOST_VIEWED_FEED = 'MostViewed'

# One breaker id for the whole host: with no keys there is nothing to scope
# it by, and a dead host should stop costing timeouts after 3 tries. Only host
# faults count (etl_lib.is_host_fault): a 403/404/410 on one feed says nothing
# about the other eight, and a total RSS shutdown already reads as an outage
# through `articles_pending == 0`.
NYT_RSS_ENDPOINT = 'nyt:rss'

# Plain, generic User-Agent. Carries nothing that identifies the site or owner.
NYT_RSS_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (compatible; RSS reader)',
    'Accept': 'application/rss+xml, application/xml;q=0.9, */*;q=0.8',
}

_NS = {
    'dc': 'http://purl.org/dc/elements/1.1/',
    'media': 'http://search.yahoo.com/mrss/',
}

# /YYYY/MM/DD/{section}/... — the first segment after the date is the desk.
_URL_SECTION_RE = re.compile(r'^/\d{4}/\d{2}/\d{2}/([A-Za-z0-9-]+)/')
# The story's dateline anywhere in the path (also /interactive/YYYY/MM/DD/...).
_URL_DATE_RE = re.compile(r'/(\d{4})/(\d{2})/(\d{2})/')
# /live/YYYY/MM/DD/{section}/{topic}[/{post}]: the live blog every post hangs off.
_LIVE_ROOT_RE = re.compile(r'^/live/\d{4}/\d{2}/\d{2}/[^/]+/([^/]+)')
# A live blog's pinned summary post, titled only "Here's the latest.". Whole
# title only: "Here's the latest on X" names its subject and is kept.
_GENERIC_TITLE_RE = re.compile(r"here['\u2019]?s the latest[.!]?", re.IGNORECASE)
# Slug words plain Title Case gets wrong.
_SLUG_WORDS: Dict[str, str] = {
    w.lower(): w for w in (
        'AfD', 'AOC', 'CDC', 'CEO', 'CIA', 'CPI', 'DHS', 'DOJ', 'EPA', 'FAA',
        'FBI', 'FDA', 'FEMA', 'G7', 'G20', 'GDP', 'GOP', 'ICE', 'IRS', 'MLB', 'NASA',
        'NATO', 'NBA', 'NFL', 'NHL', 'NYC', 'SEC', 'TSA', 'TV', 'UK', 'UN',
        'a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or',
        'the', 'to', 'vs', 'with',
    )
}
# NYT datelines are New York calendar days.
_NYT_TZ = ZoneInfo('America/New_York')

# Enforce a >=1s minimum between NYT HTTP calls. Polite for keyless traffic.
# MinInterval sleeps outside its lock, so it never serializes other workers.
_NYT_MIN_INTERVAL_S = 1.0
_nyt_pacer = MinInterval(_NYT_MIN_INTERVAL_S)


def _nyt_min_interval() -> None:
    _nyt_pacer.wait()


def feed_url(feed: str) -> str:
    return f"{NYT_RSS_BASE_URL}/{feed}.xml"


def clean_url(url: Optional[str]) -> Optional[str]:
    """Strip query string and fragment so the `url` upsert key stays stable."""
    if not url:
        return None
    url = url.strip()
    if not url:
        return None
    parts = urlsplit(url)
    return urlunsplit((parts.scheme, parts.netloc, parts.path, '', ''))


def is_video_url(url: Optional[str]) -> bool:
    """True for an NYT video page (`https://www.nytimes.com/video/...`)."""
    return bool(url) and urlsplit(url).path.startswith('/video/')


def section_from_url(url: Optional[str]) -> Optional[str]:
    """Lowercased first path segment after the date, or None.

    `/2026/12/06/us/politics/x.html` -> `us`, matching the slugs the section
    feeds write. `/interactive/...` and `/live/...` URLs give None.
    """
    if not url:
        return None
    match = _URL_SECTION_RE.match(urlsplit(url).path)
    return match.group(1).lower() if match else None


def is_generic_title(title: Optional[str]) -> bool:
    """True when the whole title is "Here's the latest." and names no subject."""
    return bool(title) and _GENERIC_TITLE_RE.fullmatch(title.strip()) is not None


def live_blog_url(url: Optional[str]) -> Optional[str]:
    """The main page of the live blog a `/live/...` URL belongs to, or None."""
    if not url:
        return None
    parts = urlsplit(url)
    match = _LIVE_ROOT_RE.match(parts.path)
    if not match:
        return None
    return urlunsplit((parts.scheme, parts.netloc, match.group(0), '', ''))


def live_blog_label(url: Optional[str]) -> Optional[str]:
    """Title Case label from a live blog's topic slug, or None without a topic.

    `/live/2026/12/10/business/inflation-cpi-report-november/latest`
    -> `Inflation CPI Report November`.
    """
    match = _LIVE_ROOT_RE.match(urlsplit(url).path) if url else None
    if not match:
        return None
    words = [w for w in match.group(1).lower().split('-') if w]
    label = ' '.join(_SLUG_WORDS.get(w, w[:1].upper() + w[1:]) for w in words)
    label = re.sub(r'\bAr 15\b', 'AR-15', label)
    label = label[:1].upper() + label[1:]
    return None if not label or is_generic_title(label) else label


def resolve_generic_titles(
    popular: List[Dict[str, Any]], by_section: List[Dict[str, Any]]
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Drop or label every item titled only "Here's the latest.".

    Needs all of a run's feeds at once: a live blog's main page can come from
    World while its pinned post comes from US. For each such item (Iain,
    2026-12-22: "label or hide"):

    1. a real headline from the same live blog is in these feeds -> dropped;
    2. otherwise titled from the URL's topic slug, one per live blog;
    3. no topic in the URL (a detached copy) -> dropped.

    A labelled item takes the live blog's main page as its URL and joins
    `popular`, the insert-only list. So it stays one row per live blog however
    often NYT renames the pinned post, never overwrites a headline already
    stored for that page, and is itself replaced once any feed carries the
    page's real headline (from MostViewed, title and abstract only: see
    news_db_helper._replace_live_blog_labels).
    """
    everything = by_section + popular
    titled = {
        live_blog_url(a['url']) for a in everything if not is_generic_title(a['title'])
    }
    labelled: Dict[str, Dict[str, Any]] = {}
    # Section feeds first: their copy carries the section slug.
    for article in everything:
        if not is_generic_title(article['title']):
            continue
        blog = live_blog_url(article['url'])
        label = live_blog_label(article['url'])
        if blog is None or label is None or blog in titled or blog in labelled:
            continue
        labelled[blog] = {**article, 'title': label, 'url': blog}

    return (
        [a for a in popular if not is_generic_title(a['title'])] + list(labelled.values()),
        [a for a in by_section if not is_generic_title(a['title'])],
    )


def url_date(url: Optional[str]) -> Optional[date]:
    """The YYYY/MM/DD dateline in an article URL's path, or None."""
    if not url:
        return None
    match = _URL_DATE_RE.search(urlsplit(url).path)
    if not match:
        return None
    try:
        return date(int(match.group(1)), int(match.group(2)), int(match.group(3)))
    except ValueError:
        return None


def _text(el: Optional[ET.Element]) -> Optional[str]:
    if el is None or el.text is None:
        return None
    value = el.text.strip()
    return value or None


def _published_at(raw: Optional[str], url: Optional[str] = None) -> Optional[str]:
    """`pubDate` as ISO 8601, held to the story's URL dateline.

    RSS `pubDate` is the time a story was last *updated*, not first
    published (live stories run hours to days ahead of the API's
    `published_date`). When it falls on a later New York day than the URL's
    YYYY/MM/DD, the URL date (00:00 New York) is used instead, so an old story
    that was updated today does not sort or summarise as today's news.
    """
    if not raw:
        return None
    try:
        dt = parsedate_to_datetime(raw)
    except (TypeError, ValueError):
        return None
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    dateline = url_date(url)
    if dateline is not None and dt.astimezone(_NYT_TZ).date() > dateline:
        dt = datetime(dateline.year, dateline.month, dateline.day, tzinfo=_NYT_TZ)
    return dt.isoformat()


def _byline(raw: Optional[str]) -> Optional[str]:
    """`dc:creator` in the API's 'By X' form, which /news shows as is."""
    if not raw:
        return None
    return raw if raw.lower().startswith('by ') else f'By {raw}'


def _image_url(item: ET.Element) -> Optional[str]:
    for media in item.findall('media:content', _NS):
        if media.get('medium') == 'image' and media.get('url'):
            return media.get('url')
    return None


def parse_nyt_rss(xml_doc: Union[bytes, str], section: Optional[str] = None) -> List[Dict[str, Any]]:
    """Parse one NYT RSS document into article dicts.

    Reads `channel/item` only: the channel carries its own `<link>` elements
    (`https://www.nytimes.com`, `/section/technology`) that a loose `.//link`
    search would take for articles.

    `section` is the slug to stamp on every item (a section feed). Without it
    (MostViewed) each item's section comes from its URL path.

    Pass the raw response bytes, so the document's own encoding declaration
    decides the decoding (rss.nytimes.com sends no charset header).

    Raises ET.ParseError on a document that is not XML.
    """
    root = ET.fromstring(xml_doc)
    channel = root.find('channel')
    if channel is None:
        return []

    articles: List[Dict[str, Any]] = []
    for item in channel.findall('item'):
        url = clean_url(_text(item.find('link')))
        title = _text(item.find('title'))
        if not url or not title:
            continue
        # Video pages carry no image in the feed and read as bare cards (Iain, 2026-12-08: skip them).
        if is_video_url(url):
            continue
        articles.append({
            'section': section if section is not None else section_from_url(url),
            'title': title,
            'url': url,
            'abstract': _text(item.find('description')),
            'byline': _byline(_text(item.find('dc:creator', _NS))),
            'image_url': _image_url(item),
            'published_at': _published_at(_text(item.find('pubDate')), url),
        })
    return articles


def fetch_nyt_rss(
    feed: str,
    section: Optional[str] = None,
    errors: Optional[List[str]] = None,
) -> Optional[List[Dict[str, Any]]]:
    """Fetch and parse one NYT RSS feed.

    Args:
        feed: RSS feed name, e.g. 'Technology' or 'MostViewed'.
        section: slug stamped on every item; None derives it from each URL.
        errors: list every failure is appended to. Without it a failure is
                only printed, so the caller cannot tell "NYT is down" from
                "this feed had no stories", which is how a run that wrote 0
                articles once reached etl_runs with an empty `errors` array.

    Returns:
        The articles, an empty list when a 200 carried no items (also
        recorded in `errors`), or None on failure.
    """
    def _fail(msg: str) -> None:
        print(msg)
        if errors is not None:
            errors.append(msg)

    url = feed_url(feed)
    session = get_http_session()

    try:
        breaker.check(NYT_RSS_ENDPOINT)
        _nyt_min_interval()
        response = session.get(url, headers=NYT_RSS_HEADERS, timeout=HTTP_TIMEOUT)
        if response.status_code == 404:
            # Carried over from the API era, whose gateway 404'd live sections
            # intermittently. Unknown whether the RSS host does; drop this once
            # the logs show it never fires.
            _nyt_min_interval()
            response = session.get(url, headers=NYT_RSS_HEADERS, timeout=HTTP_TIMEOUT)
        # 403/404/410 raise here and land in `errors` as failures, not
        # "empty". Only host faults trip the breaker (below). 5xx was already
        # retried by the session.
        response.raise_for_status()
        articles = parse_nyt_rss(response.content, section=section)
        breaker.record_success(NYT_RSS_ENDPOINT)
    except EndpointUnavailable as e:
        _fail(f"NYT feed {feed} skipped: {e}")
        return None
    except requests.exceptions.RequestException as e:
        if is_host_fault(e):
            breaker.record_failure(NYT_RSS_ENDPOINT, e)
        _fail(f"Error fetching NYT feed {feed}: {e}")
        return None
    except ET.ParseError as e:
        # A 200 that is not XML (a block page, a captcha) is a host fault too.
        breaker.record_failure(NYT_RSS_ENDPOINT, e)
        _fail(f"Error parsing NYT feed {feed}: {e}")
        return None
    except Exception as e:
        _fail(f"Error parsing NYT feed {feed}: {e}")
        return None

    if not articles:
        _fail(f"NYT feed {feed} returned no articles")
    return articles


if __name__ == "__main__":
    print("=" * 60)
    print("Fetching NYT RSS feeds...")
    print("=" * 60)

    errs: List[str] = []
    for slug, name in [('technology', 'Technology'), (None, NYT_MOST_VIEWED_FEED)]:
        items = fetch_nyt_rss(name, section=slug, errors=errs)
        print(f"\n--- {name} ---")
        if items is None:
            print("  failed")
            continue
        with_image = sum(1 for a in items if a.get('image_url'))
        print(f"  {len(items)} articles, {with_image} with an image")
        for article in items[:3]:
            print(f"  - [{article.get('section')}] {article.get('title')}")
            print(f"    {article.get('published_at')}  {article.get('url')}")
    if errs:
        print("\nErrors:")
        for e in errs:
            print(f"  - {e}")
