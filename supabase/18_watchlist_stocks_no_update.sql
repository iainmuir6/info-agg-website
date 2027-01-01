-- ============================================================
-- 18_watchlist_stocks_no_update.sql — favorites are added or removed, never edited
--
-- 17 counts a person's tracked stocks through their favorites, and the
-- auto-untrack (15) fires only on DELETE. With UPDATE, a signed-in user could
-- point a favorite's stock_id at another stock: the added one stayed tracked,
-- stopped counting against them, and repeating it filled all 10 slots. No app
-- code updates this table (its one upsert ignores duplicates, which needs
-- INSERT only).
--
-- Scoped to info_agg.watchlist_stocks. Safe to re-run. Needs 07 and 15.
-- ============================================================

REVOKE UPDATE ON info_agg.watchlist_stocks FROM authenticated;

DROP POLICY IF EXISTS watchlist_stocks_update ON info_agg.watchlist_stocks;
