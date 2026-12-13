-- Check each baseline separately, before filtering channels. New channels can
-- contribute when every store has rows on both sides of the comparison.
store_periods AS (
  SELECT DISTINCT sm_store_id, periods.position
  FROM period_ranges periods JOIN `DATASET.rpt_executive_summary_daily`
    ON `DATASET.rpt_executive_summary_daily`.date BETWEEN periods.range_start AND periods.range_end
  WHERE TRUE [[AND {{store}}]]
),
store_coverage AS (
  -- Each identified store must contribute exactly two distinct store-period pairs.
  -- COUNT(DISTINCT) ignores NULL, so an unidentified row must fail this check separately.
  SELECT baseline.position,
    COUNTIF(sm_store_id IS NULL) = 0 AND COUNT(*) = 2 * COUNT(DISTINCT sm_store_id) AS comparable
  FROM periods baseline
  JOIN store_periods seen ON seen.position IN (1, baseline.position)
  WHERE baseline.position > 1
  GROUP BY baseline.position
),
