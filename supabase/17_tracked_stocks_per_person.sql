-- ============================================================
-- 17_tracked_stocks_per_person.sql — at most 3 tracked stocks per person
--
-- 15 caps tracked_stocks at 10 for the whole site, and sign-up is open, so one
-- account could take every slot. track_and_favorite now also counts the
-- caller's own: stocks they added and still favorite. Mirrors
-- TRACKED_STOCKS_PER_PERSON in lib/tracked-stocks-shared.ts. A stock already
-- tracked can always be favorited, and rows added before this stay.
--
-- Replaces one function in info_agg; its service_role-only grant (15) is kept
-- by CREATE OR REPLACE. Safe to re-run. Needs 15.
-- ============================================================

CREATE OR REPLACE FUNCTION info_agg.track_and_favorite(p_stock uuid, p_user uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    per_person CONSTANT integer := 3;  -- mirrors TRACKED_STOCKS_PER_PERSON
    n integer;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('info_agg.tracked_stocks'));
    IF NOT EXISTS (SELECT 1 FROM info_agg.tracked_stocks WHERE stock_id = p_stock)
       AND (SELECT count(*)
              FROM info_agg.tracked_stocks t
              JOIN info_agg.watchlist_stocks w
                ON w.stock_id = t.stock_id AND w.user_id = p_user
             WHERE t.added_by = p_user) >= per_person THEN
        RAISE EXCEPTION 'tracked_stocks per-person limit reached (%)', per_person
            USING ERRCODE = 'P0001', HINT = 'tracked_stocks_per_person';
    END IF;
    INSERT INTO info_agg.tracked_stocks (stock_id, added_by)
        VALUES (p_stock, p_user)
        ON CONFLICT (stock_id) DO NOTHING;
    INSERT INTO info_agg.watchlist_stocks (user_id, stock_id)
        VALUES (p_user, p_stock)
        ON CONFLICT (user_id, stock_id) DO NOTHING;
    SELECT count(*) INTO n FROM info_agg.tracked_stocks;
    RETURN n;
END;
$$;
