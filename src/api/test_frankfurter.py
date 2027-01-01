"""Offline check that one run makes one Frankfurter request. No network.

    python src/api/test_frankfurter.py
"""
import os
import sys
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest import mock

_API_DIR = os.path.dirname(os.path.abspath(__file__))
if _API_DIR not in sys.path:
    sys.path.insert(0, _API_DIR)

from markets import frankfurter as f  # noqa: E402


class OneRequestTest(unittest.TestCase):
    def _quotes(self, get):
        with mock.patch.object(f, '_fetch', None), mock.patch.object(f.requests, 'get', side_effect=get) as m:
            with ThreadPoolExecutor(max_workers=4) as pool:
                quotes = list(pool.map(f.fetch_forex_quote, f.FOREX_PAIRS))
        self.assertEqual(m.call_count, 1)
        return quotes

    def test_a_stalled_service_is_asked_once(self):
        def stall(*_a, **_k):
            time.sleep(0.05)
            raise f.requests.exceptions.ReadTimeout('stalled')
        self.assertEqual(self._quotes(stall), [None] * len(f.FOREX_PAIRS))

    def test_every_pair_waits_for_the_one_answer(self):
        def answer(*_a, **_k):
            time.sleep(0.05)
            rates = {s: 2.0 for s in f._symbols()}
            return mock.Mock(json=lambda: {'rates': {'2026-12-29': rates, '2026-12-30': rates}})
        self.assertTrue(all(q['current_price'] == 2.0 for q in self._quotes(answer)))


if __name__ == '__main__':
    unittest.main()
