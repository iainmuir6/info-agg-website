-- 16_generic_live_titles.sql
--
-- One-off cleanup of news_articles rows titled only "Here's the latest.", the
-- pinned summary post of an NYT live blog. The ETL no longer writes them
-- (resolve_generic_titles in src/api/news/nyt.py); run this once that code is
-- live, or the next run puts back any row still in a feed. Data only, no schema
-- change. Safe to re-run, and a no-op on a fresh database.
--
-- Same rule as the ETL: delete a row when its live blog has a real headline
-- stored or its URL has no topic; otherwise keep the first stored row per live
-- blog, titled from the topic and pointed at the live blog's main page. The
-- labels are what live_blog_label() returns. A live blog not listed keeps its
-- row untouched, and the last SELECT shows it.

BEGIN;

CREATE TEMP TABLE generic_live ON COMMIT DROP AS
SELECT id, fetched_at,
       substring(url FROM '^https://www\.nytimes\.com/live/\d{4}/\d{2}/\d{2}/[^/]+/[^/]+') AS blog
FROM info_agg.news_articles
WHERE source = 'nyt'
  AND title ~* '^\s*here[''’]?s the latest[.!]?\s*$';

-- No topic, or the live blog already has a real headline.
DELETE FROM info_agg.news_articles n
USING generic_live g
WHERE n.id = g.id
  AND (g.blog IS NULL OR EXISTS (
        SELECT 1 FROM info_agg.news_articles r
        WHERE (r.url = g.blog OR starts_with(r.url, g.blog || '/'))
          AND r.id NOT IN (SELECT id FROM generic_live)));

-- Extra copies within one live blog; the first stored stays.
DELETE FROM info_agg.news_articles n
USING (SELECT g.id, row_number() OVER (PARTITION BY g.blog ORDER BY g.fetched_at, g.id) AS rn
       FROM generic_live g
       WHERE g.blog IS NOT NULL) d
WHERE n.id = d.id AND d.rn > 1;

UPDATE info_agg.news_articles n
SET title = l.label, url = g.blog
FROM generic_live g
JOIN (VALUES
        ('https://www.nytimes.com/live/2026/12/17/us/trump-epstein-files-bill-veto',         'Trump Epstein Files Bill Veto'),
        ('https://www.nytimes.com/live/2026/12/15/us/alex-pretti-minnesota-ice',             'Alex Pretti Minnesota ICE'),
        ('https://www.nytimes.com/live/2026/12/10/business/inflation-cpi-report-november',   'Inflation CPI Report November'),
        ('https://www.nytimes.com/live/2026/12/06/us/chuck-schumer-retiring',                'Chuck Schumer Retiring'),
        ('https://www.nytimes.com/live/2026/12/04/business/jobs-report-economy',             'Jobs Report Economy'),
        ('https://www.nytimes.com/live/2026/11/23/technology/nvidia-jensen-huang-reinstated', 'Nvidia Jensen Huang Reinstated')
     ) AS l(blog, label) ON l.blog = g.blog
WHERE n.id = g.id;

COMMIT;

-- Expect no rows.
SELECT id, url, title, fetched_at
FROM info_agg.news_articles
WHERE source = 'nyt'
  AND title ~* '^\s*here[''’]?s the latest[.!]?\s*$';
