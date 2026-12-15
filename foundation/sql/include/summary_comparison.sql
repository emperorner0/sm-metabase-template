-- Keep the current selection. Only draw or subtract the first comparison when the stores match.
-- @include summary_selected
-- @include periods
-- @include store_coverage
summary_comparison AS (
  SELECT ranges.* FROM period_ranges ranges
  LEFT JOIN store_coverage USING (position)
  WHERE position = 1 OR (position = 2 AND comparable)
),
