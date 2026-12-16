-- source_records holds the queue's open records (is_open) and at most one other, which says
-- the source has a record in scope: with none open, the queue reads clear; with neither, the
-- card is empty and hides. Open records are read alone, so a table clustered by state skips
-- its closed records, and the other reads no more than the store column.
bands AS (
  SELECT IF(COALESCE(is_open, FALSE),
-- @include age_band
    , NULL) AS age_band,
    COUNTIF(is_open) AS queue_records, MIN(age_hours) AS minimum_age
  FROM source_records GROUP BY age_band
), totals AS (
  SELECT *, SUM(queue_records) OVER () AS backlog_total FROM bands
)
SELECT COALESCE(age_band, 'Queue clear') AS age_band, queue_records, backlog_total
FROM totals WHERE age_band IS NOT NULL OR backlog_total = 0
ORDER BY minimum_age NULLS LAST
