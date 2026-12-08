"""Offline tests for the NYT RSS fetcher and the news sync. No network, no DB writes.

    source _agg_venv/bin/activate && python -m unittest src/api/test_nyt_rss.py
    python src/api/test_nyt_rss.py        # same thing

Parses a saved sample feed (src/api/news/fixtures/nyt_rss_sample.xml): channel
links are ignored, query strings and fragments are stripped, the first
media image is picked, and a MostViewed item's section comes from its URL
path, bylines keep the API's 'By X' form, and pubDate is held to the URL's
dateline. Also covers fetch_nyt_rss's error contract and breaker against a
fake HTTP session, and sync_nyt_data's write order, MostViewed insert-only and
published_at-on-insert-only against a fake upsert and URL lookup.
"""
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

import requests

_API_DIR = os.path.dirname(os.path.abspath(__file__))
if _API_DIR not in sys.path:
    sys.path.insert(0, _API_DIR)

from etl_lib import EndpointBreaker  # noqa: E402
from news import nyt  # noqa: E402
from news import news_db_helper  # noqa: E402

FIXTURE = Path(_API_DIR) / 'news' / 'fixtures' / 'nyt_rss_sample.xml'
SAMPLE = FIXTURE.read_text(encoding='utf-8')


def _response(status: int, body: str = '') -> requests.Response:
    r = requests.Response()
    r.status_code = status
    r._content = body.encode('utf-8')
    r.encoding = 'utf-8'
    r.url = 'https://rss.nytimes.com/services/xml/rss/nyt/Test.xml'
    return r


class FakeSession:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def get(self, url, headers=None, timeout=None):
        self.calls.append({'url': url, 'headers': headers, 'timeout': timeout})
        nxt = self.responses.pop(0)
        if isinstance(nxt, Exception):
            raise nxt
        return nxt


class ParseTests(unittest.TestCase):
    def test_section_feed(self):
        items = nyt.parse_nyt_rss(SAMPLE, section='technology')
        urls = [a['url'] for a in items]

        # Untitled item dropped; channel <link>s never become articles.
        self.assertEqual(len(items), 3)
        self.assertNotIn('https://www.nytimes.com/section/technology', urls)
        self.assertNotIn('https://www.nytimes.com', urls)

        # A section feed stamps its own slug on every item.
        self.assertEqual({a['section'] for a in items}, {'technology'})

        one, two, three = items
        self.assertEqual(one['title'], 'Story One')
        self.assertEqual(one['url'], 'https://www.nytimes.com/2026/12/08/us/politics/story-one.html')
        self.assertEqual(one['abstract'], 'Abstract one.')
        self.assertEqual(one['byline'], 'By Writer A and Writer B')
        self.assertEqual(one['published_at'], '2026-12-08T20:01:34+00:00')
        # First media:content with medium="image", skipping the video.
        self.assertEqual(
            one['image_url'],
            'https://static01.nyt.com/images/2026/12/08/story-one-mediumSquareAt3X.jpg',
        )

        # Query string and fragment stripped.
        self.assertEqual(two['url'], 'https://www.nytimes.com/2026/12/07/Technology/story-two.html')
        self.assertIsNone(two['image_url'])
        self.assertEqual(two['published_at'], '2026-12-07T10:00:00-05:00')

        self.assertIsNone(three['abstract'])
        self.assertIsNone(three['byline'])
        self.assertIsNone(three['published_at'])

    def test_byline_keeps_by_prefix(self):
        self.assertEqual(nyt._byline('Carl Hulse'), 'By Carl Hulse')
        self.assertEqual(nyt._byline('By Carl Hulse'), 'By Carl Hulse')
        self.assertIsNone(nyt._byline(None))

    def test_pubdate_later_than_url_date_is_capped(self):
        doc = (
            '<rss xmlns:dc="http://purl.org/dc/elements/1.1/" version="2.0"><channel>'
            '<item><title>Updated</title>'
            '<link>https://www.nytimes.com/2026/12/06/us/politics/updated.html</link>'
            '<pubDate>Tue, 08 Dec 2026 14:15:00 +0000</pubDate></item>'
            # 01:30 UTC on the 7th is still the 6th in New York: kept as is.
            '<item><title>Late Night</title>'
            '<link>https://www.nytimes.com/2026/12/06/us/late.html</link>'
            '<pubDate>Mon, 07 Dec 2026 01:30:00 +0000</pubDate></item>'
            '<item><title>Interactive</title>'
            '<link>https://www.nytimes.com/interactive/2026/12/05/world/x.html</link>'
            '<pubDate>Tue, 08 Dec 2026 14:15:00 +0000</pubDate></item>'
            '<item><title>No Dateline</title>'
            '<link>https://www.nytimes.com/live/world/x</link>'
            '<pubDate>Tue, 08 Dec 2026 14:15:00 +0000</pubDate></item>'
            '</channel></rss>'
        )
        updated, late, interactive, live = nyt.parse_nyt_rss(doc, section='us')
        self.assertEqual(updated['published_at'], '2026-12-06T00:00:00-05:00')
        self.assertEqual(late['published_at'], '2026-12-07T01:30:00+00:00')
        self.assertEqual(interactive['published_at'], '2026-12-05T00:00:00-05:00')
        self.assertEqual(live['published_at'], '2026-12-08T14:15:00+00:00')

    def test_bytes_use_the_documents_encoding(self):
        doc = ('<?xml version="1.0" encoding="ISO-8859-1"?><rss version="2.0"><channel>'
               '<item><title>Caf\u00e9</title>'
               '<link>https://www.nytimes.com/2026/12/08/arts/cafe.html</link></item>'
               '</channel></rss>').encode('latin-1')
        self.assertEqual(nyt.parse_nyt_rss(doc)[0]['title'], 'Caf\u00e9')

    def test_video_items_are_skipped(self):
        doc = SAMPLE.replace(b'https://www.nytimes.com/2026/', b'https://www.nytimes.com/video/2026/', 1) if isinstance(SAMPLE, bytes) else SAMPLE.replace('https://www.nytimes.com/2026/', 'https://www.nytimes.com/video/2026/', 1)
        self.assertEqual(len(nyt.parse_nyt_rss(doc)), len(nyt.parse_nyt_rss(SAMPLE)) - 1)
        self.assertTrue(nyt.is_video_url('https://www.nytimes.com/video/opinion/100000011326355/x.html'))
        self.assertFalse(nyt.is_video_url('https://www.nytimes.com/2026/12/08/us/video-games.html'))
        self.assertFalse(nyt.is_video_url(None))

    def test_most_viewed_derives_section_from_url(self):
        items = nyt.parse_nyt_rss(SAMPLE)
        self.assertEqual([a['section'] for a in items], ['us', 'technology', None])

    def test_section_from_url(self):
        cases = {
            'https://www.nytimes.com/2026/12/06/us/politics/x.html': 'us',
            'https://www.nytimes.com/2026/12/01/books/review/x.html': 'books',
            'https://www.nytimes.com/2026/12/06/arts/design/x.html': 'arts',
            'https://www.nytimes.com/2026/12/02/Movies/x.html?a=1': 'movies',
            'https://www.nytimes.com/interactive/2026/12/06/us/x.html': None,
            'https://www.nytimes.com/live/2026/12/06/world/x': None,
            None: None,
        }
        for url, want in cases.items():
            self.assertEqual(nyt.section_from_url(url), want, url)

    def test_clean_url(self):
        self.assertEqual(
            nyt.clean_url(' https://www.nytimes.com/2026/12/08/a.html?smid=x#y '),
            'https://www.nytimes.com/2026/12/08/a.html',
        )
        self.assertIsNone(nyt.clean_url(''))
        self.assertIsNone(nyt.clean_url(None))

    def test_section_map(self):
        self.assertNotIn('insider', nyt.NYT_SECTION_FEEDS)
        self.assertEqual(len(nyt.NYT_SECTIONS), 8)
        self.assertEqual(nyt.NYT_SECTIONS, list(nyt.NYT_SECTION_FEEDS))


class FetchTests(unittest.TestCase):
    def setUp(self):
        self.breaker = EndpointBreaker()
        patches = [
            mock.patch.object(nyt, 'breaker', self.breaker),
            mock.patch.object(nyt, '_nyt_min_interval', lambda: None),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)

    def _fetch(self, responses, **kw):
        session = FakeSession(responses)
        errors = []
        with mock.patch.object(nyt, 'get_http_session', return_value=session):
            result = nyt.fetch_nyt_rss('Technology', errors=errors, **kw)
        return result, errors, session

    def test_ok(self):
        result, errors, session = self._fetch([_response(200, SAMPLE)], section='technology')
        self.assertEqual(len(result), 3)
        self.assertEqual(errors, [])
        call = session.calls[0]
        self.assertEqual(call['url'], 'https://rss.nytimes.com/services/xml/rss/nyt/Technology.xml')
        self.assertIn('User-Agent', call['headers'])
        self.assertIsNotNone(call['timeout'])

    def test_empty_feed_is_recorded(self):
        empty = '<rss version="2.0"><channel><title>x</title><link>https://www.nytimes.com</link></channel></rss>'
        result, errors, _ = self._fetch([_response(200, empty)])
        self.assertEqual(result, [])
        self.assertEqual(errors, ['NYT feed Technology returned no articles'])

    def test_404_retried_once(self):
        result, errors, session = self._fetch([_response(404), _response(200, SAMPLE)])
        self.assertEqual(len(result), 3)
        self.assertEqual(len(session.calls), 2)
        self.assertEqual(errors, [])

    def test_404_twice_is_a_failure(self):
        result, errors, _ = self._fetch([_response(404), _response(404)])
        self.assertIsNone(result)
        self.assertEqual(len(errors), 1)
        self.assertIn('404', errors[0])

    def test_403_and_410_are_failures(self):
        for status in (403, 410):
            result, errors, _ = self._fetch([_response(status)])
            self.assertIsNone(result, status)
            self.assertIn(str(status), errors[0])

    def test_path_errors_do_not_trip_the_breaker(self):
        # One retired or blocked feed says nothing about the other eight.
        for status in (403, 410, 404, 403):
            responses = [_response(status)] * (2 if status == 404 else 1)
            result, errors, _ = self._fetch(responses)
            self.assertIsNone(result, status)
            self.assertEqual(len(errors), 1, status)
        self.assertFalse(self.breaker.tripped(nyt.NYT_RSS_ENDPOINT))
        result, errors, _ = self._fetch([_response(200, SAMPLE)])
        self.assertEqual(len(result), 3)

    def test_non_xml_200_is_a_failure(self):
        result, errors, _ = self._fetch([_response(200, '<html><body>blocked')])
        self.assertIsNone(result)
        self.assertTrue(errors[0].startswith('Error parsing NYT feed Technology'))

    def test_non_xml_200_counts_toward_the_breaker(self):
        for _ in range(3):
            self._fetch([_response(200, '<html><body>blocked')])
        self.assertTrue(self.breaker.tripped(nyt.NYT_RSS_ENDPOINT))

    def test_5xx_counts_toward_the_breaker(self):
        for _ in range(3):
            self._fetch([_response(503)])
        self.assertTrue(self.breaker.tripped(nyt.NYT_RSS_ENDPOINT))

    def test_breaker_trips_after_three_failures(self):
        down = requests.exceptions.ConnectionError('refused')
        for _ in range(3):
            result, _, _ = self._fetch([down])
            self.assertIsNone(result)
        result, errors, session = self._fetch([])
        self.assertIsNone(result)
        self.assertEqual(session.calls, [])  # never called
        self.assertIn('skipped', errors[0])


class SyncTests(unittest.TestCase):
    def setUp(self):
        self.writes = []

        def fake_upsert(supabase, table, rows, on_conflict=None, errors=None,
                        ignore_duplicates=False):
            if not rows:
                return 0
            self.writes.append({'table': table, 'rows': rows, 'on_conflict': on_conflict,
                                'ignore_duplicates': ignore_duplicates})
            return len(rows)

        # URLs "already in the table". A write adds to it, like the real one.
        self.stored = set()

        def fake_existing(supabase, urls, errors=None):
            return {u for u in urls if u in self.stored}

        def tracking_upsert(*args, **kw):
            n = fake_upsert(*args, **kw)
            self.stored.update(r['url'] for r in args[2])
            return n

        mv = nyt.parse_nyt_rss(SAMPLE)
        tech = nyt.parse_nyt_rss(SAMPLE, section='technology')

        def fake_fetch(feed, section=None, errors=None):
            self.fetched.append(feed)
            if feed == 'MostViewed':
                return mv
            if feed == 'Technology':
                return tech
            if feed == 'World':
                errors.append('Error fetching NYT feed World: 403')
                return None
            return []

        self.fetched = []
        patches = [
            mock.patch.object(news_db_helper, 'chunked_upsert', tracking_upsert),
            mock.patch.object(news_db_helper, '_existing_urls', fake_existing),
            mock.patch.object(news_db_helper, 'fetch_nyt_rss', fake_fetch),
            mock.patch.dict(os.environ, {}, clear=False),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        for name in ('NEWS_SOURCE', 'NYT_API_KEY_1', 'NYT_API_KEY_2', 'NYT_API_KEY_3', 'NYT_API_KEY'):
            os.environ.pop(name, None)

    def test_most_viewed_written_first_then_sections(self):
        stats = news_db_helper.sync_nyt_data(None, sections=['technology', 'world', 'insider'])

        self.assertEqual(self.fetched, ['MostViewed', 'Technology', 'World'])
        # MostViewed inserts all three; Technology then finds them stored and
        # rewrites them with its own slug but without published_at.
        self.assertEqual(len(self.writes), 2)
        first, second = self.writes
        self.assertEqual(first['table'], 'news_articles')
        self.assertEqual(first['on_conflict'], 'url')
        self.assertEqual([r['section'] for r in first['rows']], ['us', 'technology', None])
        self.assertEqual({r['section'] for r in second['rows']}, {'technology'})
        self.assertTrue(all('published_at' in r for r in first['rows']))
        self.assertTrue(all('published_at' not in r for r in second['rows']))
        self.assertTrue(all(r['source'] == 'nyt' for w in self.writes for r in w['rows']))

        self.assertEqual(stats['sections_processed'], 3)
        self.assertEqual(stats['articles_pending'], 6)
        self.assertEqual(stats['articles_inserted'], 6)
        self.assertIn('NYT section insider has no RSS feed; skipped', stats['errors'])
        self.assertIn('Error fetching NYT feed World: 403', stats['errors'])

    def test_total_outage_reads_as_upstream_outage(self):
        with mock.patch.object(news_db_helper, 'fetch_nyt_rss',
                               lambda feed, section=None, errors=None: None):
            stats = news_db_helper.sync_nyt_data(None, sections=['technology'])
        self.assertEqual(self.writes, [])
        self.assertEqual(stats['articles_pending'], 0)
        self.assertEqual(stats['articles_inserted'], 0)
        self.assertGreater(stats['sections_processed'], 0)

    def test_unknown_news_source(self):
        os.environ['NEWS_SOURCE'] = 'bbc'
        with self.assertRaises(ValueError):
            news_db_helper.sync_nyt_data(None, sections=['technology'])

    def test_published_at_written_on_insert_only(self):
        self.stored.add('https://x/old')
        rows = [{'url': 'https://x/old', 'title': 'Old', 'published_at': '2026-12-08T14:15:00+00:00'},
                {'url': 'https://x/new', 'title': 'New', 'published_at': '2026-12-08T15:00:00+00:00'}]
        n = news_db_helper.insert_nyt_articles(None, rows)
        self.assertEqual(n, 2)
        new_write, old_write = self.writes
        self.assertEqual(new_write['rows'][0]['published_at'], '2026-12-08T15:00:00+00:00')
        self.assertEqual(old_write['rows'][0]['url'], 'https://x/old')
        self.assertNotIn('published_at', old_write['rows'][0])

    def test_most_viewed_never_relabels_a_stored_row(self):
        mv = nyt.parse_nyt_rss(SAMPLE)
        self.stored.update(a['url'] for a in mv)
        with mock.patch.object(news_db_helper, 'fetch_nyt_rss',
                               lambda feed, section=None, errors=None:
                               mv if feed == 'MostViewed' else None):
            stats = news_db_helper.sync_nyt_data(None, sections=['technology'])
        self.assertEqual(self.writes, [])
        # Already stored counts as landed, so the run doesn't read as a dead upsert.
        self.assertEqual(stats['articles_inserted'], 3)

    def test_lookup_failure_falls_back_to_one_write(self):
        rows = [{'url': 'https://x/a', 'title': 'A', 'published_at': '2026-12-08T15:00:00+00:00'}]
        with mock.patch.object(news_db_helper, '_existing_urls',
                               lambda supabase, urls, errors=None: None):
            news_db_helper.insert_nyt_articles(None, rows, insert_only=True)
        self.assertEqual(len(self.writes), 1)
        self.assertTrue(self.writes[0]['ignore_duplicates'])
        self.assertIn('published_at', self.writes[0]['rows'][0])

    def test_dedupes_within_a_batch(self):
        rows = [{'url': 'https://x/a', 'title': 'A', 'section': 'us'},
                {'url': 'https://x/a', 'title': 'A again', 'section': 'world'},
                {'url': None, 'title': 'no url'}]
        n = news_db_helper.insert_nyt_articles(None, rows)
        self.assertEqual(n, 1)
        self.assertEqual(self.writes[0]['rows'][0]['section'], 'us')


if __name__ == '__main__':
    unittest.main()
