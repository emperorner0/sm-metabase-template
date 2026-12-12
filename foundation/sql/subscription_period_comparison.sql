WITH totals AS (
-- @include subscription_totals
)
SELECT flow.measure, flow.selected_count, flow.prior_count, SAFE_DIVIDE(flow.selected_count - flow.prior_count, flow.prior_count) AS change_rate,
  CONCAT(CAST(start_date AS STRING), ' – ', CAST(end_date AS STRING),
    IF(missing_days > 0, CONCAT(' · ', CAST(missing_days AS STRING), IF(missing_days = 1, ' day', ' days'), ' missing, totals incomplete'), '')) AS selected_dates,
  IF(UNIX_DATE(start_date) - days_in_period >= UNIX_DATE(DATE '0001-01-01'),
    CONCAT(FORMAT_DATE('%F', DATE_SUB(start_date, INTERVAL days_in_period DAY)), ' – ',
      FORMAT_DATE('%F', DATE_SUB(start_date, INTERVAL 1 DAY))), NULL) AS prior_dates
FROM totals, UNNEST([
  STRUCT('Starts' AS measure, period_starts AS selected_count, compare_period_starts AS prior_count),
  STRUCT('Active cancellations' AS measure, period_cancellations AS selected_count, compare_period_cancellations AS prior_count),
  STRUCT('Passive endings' AS measure, period_passive AS selected_count, compare_period_passive AS prior_count),
  STRUCT('Other balance changes' AS measure,
    IF(missing_days = 0 AND days_in_period IS NOT NULL,
      closing_active - opening_active - period_starts + period_cancellations + period_passive, NULL) AS selected_count,
    CAST(NULL AS INT64) AS prior_count)
]) flow WITH OFFSET AS position
ORDER BY position
