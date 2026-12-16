-- Check each baseline separately, before filtering channels. New channels can
-- contribute when every store has rows on both sides of the comparison and data
-- from the comparison's first day: before a store's first day of data, its days
-- count as zeros and would read as growth. The App Starter hides changes the same way.
store_starts AS (
  SELECT sm_store_id, MIN(date) AS first_date
  FROM `DATASET.rpt_executive_summary_daily`
  WHERE TRUE [[AND {{store}}]]
  GROUP BY sm_store_id
),
store_periods AS (
  SELECT DISTINCT sm_store_id, periods.position
  FROM period_ranges periods JOIN `DATASET.rpt_executive_summary_daily`
    ON `DATASET.rpt_executive_summary_daily`.date BETWEEN periods.range_start AND periods.range_end
    AND WITH(source_date AS `DATASET.rpt_executive_summary_daily`.date,
-- @include period_cover
    )
  WHERE TRUE [[AND {{store}}]]
),
store_coverage AS (
  -- Each identified store must contribute exactly two distinct store-period pairs.
  -- COUNT(DISTINCT) ignores NULL, so an unidentified row must fail this check separately.
  SELECT baseline.position,
    COUNTIF(seen.sm_store_id IS NULL) = 0 AND COUNT(*) = 2 * COUNT(DISTINCT seen.sm_store_id)
      AND LOGICAL_AND(starts.first_date <= baseline.start_date) AS comparable
  FROM periods baseline
  JOIN store_periods seen ON seen.position IN (1, baseline.position)
  LEFT JOIN store_starts starts ON starts.sm_store_id = seen.sm_store_id
  WHERE baseline.position > 1
  GROUP BY baseline.position
),
