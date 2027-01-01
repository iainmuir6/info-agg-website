"""Offline check of the baskets + tracked_stocks merge. No network, no DB writes.

    source _agg_venv/bin/activate && python -m unittest src/api/test_market_universe.py
    python src/api/test_market_universe.py        # same thing

Covers run_etl.merge_universe (pure) and run_etl.market_universe against a
fake Supabase client: tracked tickers are appended after the baskets, basket
classification wins, the cap holds, untrackable asset types are skipped, and a
failed or missing tracked_stocks read falls back to baskets only.
"""
import os
import re
import sys
import unittest
from pathlib import Path
from unittest import mock

_API_DIR = os.path.dirname(os.path.abspath(__file__))
if _API_DIR not in sys.path:
    sys.path.insert(0, _API_DIR)

import run_etl  # noqa: E402
from markets import markets_db_helper  # noqa: E402
import run_quick_refresh  # noqa: E402,F401  (import check: it must use market_universe)

BASKETS = {
    'core_market': ['SPY', 'QQQ'],
    'core_stocks': ['AAPL', 'SPCX'],
    'crypto': ['BTC'],
    'forex': ['EURUSD'],
}


class _FakeQuery:
    def __init__(self, rows=None, exc=None):
        self._rows, self._exc = rows or [], exc
        self.calls = []

    def __getattr__(self, name):
        def chain(*args, **kwargs):
            self.calls.append((name, args, kwargs))
            return self
        return chain

    def execute(self):
        if self._exc:
            raise self._exc
        return mock.Mock(data=self._rows)


class _FakeSupabase:
    """Read-only stand-in: any write method raises, so the test can't write."""

    def __init__(self, rows=None, exc=None):
        self.query = _FakeQuery(rows, exc)
        self.tables = []

    def table(self, name):
        self.tables.append(name)
        for write in ('insert', 'upsert', 'update', 'delete'):
            setattr(self.query, write, mock.Mock(side_effect=AssertionError(f'{write} called')))
        return self.query


def _tracked_rows(*pairs):
    return [{'added_at': f'2026-11-{i + 1:02d}', 'stocks': {'ticker': t, 'asset_type': at}}
            for i, (t, at) in enumerate(pairs)]


class MergeUniverseTest(unittest.TestCase):
    def test_baskets_only(self):
        tickers, types = run_etl.merge_universe(BASKETS, {})
        self.assertEqual(tickers, ['SPY', 'QQQ', 'AAPL', 'SPCX', 'BTC', 'EURUSD'])
        self.assertEqual(types['SPY'], 'etf')
        self.assertEqual(types['BTC'], 'crypto')

    def test_tracked_appended_after_baskets(self):
        tickers, types = run_etl.merge_universe(BASKETS, {'ANT': 'stock', 'VTI': 'etf'})
        self.assertEqual(tickers[-2:], ['ANT', 'VTI'])
        self.assertEqual(types['ANT'], 'stock')
        self.assertEqual(types['VTI'], 'etf')

    def test_basket_classification_wins(self):
        tickers, types = run_etl.merge_universe(BASKETS, {'SPY': 'stock'})
        self.assertEqual(tickers.count('SPY'), 1)
        self.assertEqual(types['SPY'], 'etf')

    def test_untrackable_types_skipped(self):
        tickers, _ = run_etl.merge_universe(BASKETS, {'DOGE': 'crypto', 'GBPUSD': 'forex'})
        self.assertNotIn('DOGE', tickers)
        self.assertNotIn('GBPUSD', tickers)

    def test_cap(self):
        tracked = {f'T{i:02d}': 'stock' for i in range(run_etl.TRACKED_STOCKS_CAP + 5)}
        tickers, _ = run_etl.merge_universe(BASKETS, tracked)
        self.assertEqual(len(tickers), 6 + run_etl.TRACKED_STOCKS_CAP)


class MarketUniverseTest(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch.object(run_etl, 'load_baskets', return_value=BASKETS)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_reads_tracked(self):
        sb = _FakeSupabase(_tracked_rows(('ANT', 'stock'), ('spcx', 'stock')))
        errors = []
        tickers, types = run_etl.market_universe(sb, errors)
        self.assertEqual(sb.tables, ['tracked_stocks'])
        self.assertIn(('limit', (run_etl.TRACKED_STOCKS_CAP,), {}), sb.query.calls)
        self.assertEqual(tickers[-1], 'ANT')
        self.assertEqual(tickers.count('SPCX'), 1)
        self.assertEqual(errors, [])

    def test_missing_table_is_silent(self):
        exc = Exception("{'code': 'PGRST205', 'message': \"Could not find the table 'info_agg.tracked_stocks'\"}")
        errors = []
        tickers, _ = run_etl.market_universe(_FakeSupabase(exc=exc), errors)
        self.assertEqual(len(tickers), 6)
        self.assertEqual(errors, [])

    def test_failed_read_falls_back_with_error(self):
        errors = []
        tickers, _ = run_etl.market_universe(_FakeSupabase(exc=Exception('timeout')), errors)
        self.assertEqual(len(tickers), 6)
        self.assertEqual(len(errors), 1)


class LoadStockIdsTest(unittest.TestCase):
    TYPES = {'SPY': 'etf', 'NEW': 'stock'}

    def _client(self, existing, created=None, exc=None):
        sb = mock.MagicMock()
        table = sb.table.return_value
        table.select.return_value.in_.return_value.execute.return_value = mock.Mock(data=existing)
        upsert = table.upsert.return_value.execute
        upsert.return_value, upsert.side_effect = mock.Mock(data=created or []), exc
        return sb, table

    def test_nothing_missing_writes_nothing(self):
        sb, table = self._client([{'ticker': 'SPY', 'id': '1'}, {'ticker': 'NEW', 'id': '2'}])
        self.assertEqual(run_etl.load_stock_ids(sb, ['SPY', 'NEW'], self.TYPES, []), {'SPY': '1', 'NEW': '2'})
        table.upsert.assert_not_called()

    def test_new_basket_ticker_gets_a_row(self):
        sb, table = self._client([{'ticker': 'SPY', 'id': '1'}], [{'ticker': 'NEW', 'id': '2'}])
        self.assertEqual(run_etl.load_stock_ids(sb, ['SPY', 'NEW'], self.TYPES, []), {'SPY': '1', 'NEW': '2'})
        table.upsert.assert_called_once_with(
            [{'ticker': 'NEW', 'asset_type': 'stock', 'is_core': True}], on_conflict='ticker')

    def test_failed_create_keeps_the_rest(self):
        sb, _ = self._client([{'ticker': 'SPY', 'id': '1'}], exc=Exception('nope'))
        errors = []
        with mock.patch('time.sleep'):
            ids = run_etl.load_stock_ids(sb, ['SPY', 'NEW'], self.TYPES, errors)
        self.assertEqual(ids, {'SPY': '1'})
        self.assertEqual(len(errors), 1)


class SyncCoreMarksTest(unittest.TestCase):
    def _run(self, rows):
        """The is_core writes, and the stocks whose tracked slot was given back."""
        stocks, tracked = mock.MagicMock(), mock.MagicMock()
        sb = mock.MagicMock()
        sb.table.side_effect = {'stocks': stocks, 'tracked_stocks': tracked}.__getitem__
        stocks.select.return_value.or_.return_value.execute.return_value = mock.Mock(data=rows)
        errors = []
        with mock.patch.object(run_etl, 'load_baskets', return_value=BASKETS):
            run_etl.sync_core_marks(sb, errors)
        self.assertEqual(errors, [])
        writes = [c.args[0]['is_core'] for c in stocks.update.call_args_list]
        marks = list(zip(writes, [c.args[1] for c in stocks.update.return_value.in_.call_args_list]))
        return marks, [c.args for c in tracked.delete.return_value.in_.call_args_list]

    def test_matching_marks_write_nothing(self):
        self.assertEqual(self._run([{'id': 'a', 'ticker': 'SPY', 'is_core': True}]), ([], []))

    def test_both_directions_change_only_what_differs(self):
        rows = [{'id': 'a', 'ticker': 'SPY', 'is_core': True}, {'id': 'b', 'ticker': 'SPCX', 'is_core': False},
                {'id': 'c', 'ticker': 'GONE', 'is_core': True}]
        marks, _ = self._run(rows)
        self.assertEqual(marks, [(True, ['SPCX']), (False, ['GONE'])])

    def test_a_stock_joining_a_basket_gives_back_its_tracked_slot(self):
        rows = [{'id': 'b', 'ticker': 'SPCX', 'is_core': False}, {'id': 'c', 'ticker': 'GONE', 'is_core': True}]
        self.assertEqual(self._run(rows)[1], [('stock_id', ['b'])])

    def test_a_slot_that_could_not_be_given_back_is_tried_again_next_run(self):
        sb = mock.MagicMock()
        stocks, tracked = mock.MagicMock(), mock.MagicMock()
        sb.table.side_effect = {'stocks': stocks, 'tracked_stocks': tracked}.__getitem__
        stocks.select.return_value.or_.return_value.execute.return_value = mock.Mock(
            data=[{'id': 'b', 'ticker': 'SPCX', 'is_core': False}])
        tracked.delete.return_value.in_.return_value.execute.side_effect = Exception('nope')
        errors = []
        with mock.patch.object(run_etl, 'load_baskets', return_value=BASKETS), mock.patch('time.sleep'):
            run_etl.sync_core_marks(sb, errors)
        stocks.update.assert_not_called()
        self.assertEqual(len(errors), 1)


class MissingQuoteTest(unittest.TestCase):
    def _sync(self, asset_type, fetcher, returns):
        with mock.patch.object(markets_db_helper, fetcher, side_effect=returns), \
                mock.patch.object(markets_db_helper, 'get_fmp_api_key', return_value='k'), \
                mock.patch.object(markets_db_helper, 'get_finnhub_api_key', return_value='k'):
            return markets_db_helper.sync_stock_data(
                None, 'X', fetch_news=False, fetch_profile=False, asset_type=asset_type,
                write_quotes=False, stock_id='1')

    def test_empty_quote_names_the_ticker(self):
        for asset_type, fetcher in (('forex', 'fetch_forex_quote'), ('commodity', 'fetch_fmp_quote'),
                                    ('stock', 'fetch_stock_quote'), ('crypto', 'fetch_crypto_quote')):
            stats = self._sync(asset_type, fetcher, lambda *a: None)
            self.assertEqual(stats['errors'], [f'X: no {asset_type} quote returned'])

    def test_recorded_reason_is_not_repeated(self):
        stats = self._sync('stock', 'fetch_stock_quote', lambda t, k, errors: errors.append('X: why'))
        self.assertEqual(stats['errors'], ['X: why'])

    def test_a_quote_adds_no_error(self):
        stats = self._sync('forex', 'fetch_forex_quote', lambda *a: {'current_price': 1.0})
        self.assertEqual(stats['errors'], [])
        self.assertEqual(len(stats['pending_quotes']), 1)


class CapParityTest(unittest.TestCase):
    def test_cap_matches_sql_and_ts(self):
        root = Path(_API_DIR).parent.parent
        sql = (root / 'supabase' / '15_tracked_stocks.sql').read_text()
        ts = (root / 'lib' / 'tracked-stocks-shared.ts').read_text()
        cap = run_etl.TRACKED_STOCKS_CAP
        self.assertRegex(sql, rf'cap CONSTANT integer := {cap};')
        self.assertRegex(ts, rf'TRACKED_STOCKS_CAP = {cap};')

    def test_per_person_limit_matches_sql_and_ts(self):
        root = Path(_API_DIR).parent.parent
        sql = (root / 'supabase' / '17_tracked_stocks_per_person.sql').read_text()
        ts = (root / 'lib' / 'tracked-stocks-shared.ts').read_text()
        limit = re.search(r'TRACKED_STOCKS_PER_PERSON = (\d+);', ts).group(1)
        self.assertRegex(sql, rf'per_person CONSTANT integer := {limit};')

    def test_quick_refresh_uses_shared_helper(self):
        src = (Path(_API_DIR) / 'run_quick_refresh.py').read_text()
        self.assertIn('market_universe(', src)
        self.assertIn('load_stock_ids(', src)
        self.assertIsNone(re.search(r'\bload_baskets\(', src))


if __name__ == '__main__':
    unittest.main()
