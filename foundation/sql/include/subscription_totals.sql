WITH published AS (
  SELECT MIN(date) AS first_date, MAX(date) AS last_date
  FROM (SELECT date FROM `DATASET.rpt_subscriptions_performance_daily` WHERE TRUE [[AND {{store}}]]) selected_calendar
  WHERE {{date}}
),
-- @include selected_period
period_days AS (
  -- The requested days of the selected period, whether or not any store has rows on them.
  SELECT date FROM (SELECT date FROM selected, UNNEST(GENERATE_DATE_ARRAY(selected.start_date, selected.end_date)) date) selected_calendar
  WHERE {{date}}
), selected_rows AS (
  SELECT sm_store_id, date, subscriptions_active, subscriptions_new, subscriptions_cancelled, subscriptions_cancelled_passive
  FROM `DATASET.rpt_subscriptions_performance_daily` JOIN period_days USING (date)
  WHERE TRUE [[AND {{store}}]]
), expected AS (
  SELECT COUNT(DISTINCT sm_store_id) AS store_count FROM selected_rows
), days AS (
  SELECT date, COUNT(DISTINCT sm_store_id) AS observed_stores, SUM(subscriptions_active) AS active_count, SUM(subscriptions_new) AS starts,
    SUM(subscriptions_cancelled) AS active_ends, SUM(subscriptions_cancelled_passive) AS passive_ends
  FROM period_days LEFT JOIN selected_rows USING (date) GROUP BY date
), period_totals AS (
  SELECT selected.start_date, selected.end_date,
    IF(bounds.days_in_period IS NULL, NULL, DATE_DIFF(selected.end_date, selected.start_date, DAY) + 1) AS days_in_period,
    SUM(starts) AS period_starts, SUM(active_ends) AS period_cancellations, SUM(passive_ends) AS period_passive,
    MAX(IF(date = selected.end_date AND observed_stores = store_count, active_count, NULL)) AS closing_active,
    -- Requested days on which a store with rows in the period has none, at either end too:
    -- the period's flows are incomplete.
    COUNTIF(observed_stores < store_count) AS missing_days
  FROM selected CROSS JOIN bounds CROSS JOIN expected LEFT JOIN days ON TRUE
  WHERE selected.end_date IS NOT NULL
  GROUP BY selected.start_date, selected.end_date, bounds.days_in_period
), selected_stores AS (
  SELECT sm_store_id, COUNT(DISTINCT date) AS days_with_rows FROM selected_rows GROUP BY sm_store_id
), opening AS (
  SELECT SUM(subscriptions_active) AS opening_active
  FROM `DATASET.rpt_subscriptions_performance_daily` JOIN selected_stores USING (sm_store_id) CROSS JOIN period_totals
  WHERE UNIX_DATE(date) = UNIX_DATE(start_date) - 1
  HAVING COUNT(DISTINCT IF(subscriptions_active IS NOT NULL, sm_store_id, NULL)) = (SELECT COUNT(*) FROM selected_stores)
), previous_by_store AS (
  SELECT sm_store_id, SUM(subscriptions_new) AS starts, SUM(subscriptions_cancelled) AS active_ends,
    SUM(subscriptions_cancelled_passive) AS passive_ends
  FROM `DATASET.rpt_subscriptions_performance_daily` JOIN selected_stores USING (sm_store_id) CROSS JOIN period_totals
  WHERE days_with_rows = days_in_period
    AND UNIX_DATE(date) >= UNIX_DATE(start_date) - days_in_period AND date < start_date
  GROUP BY sm_store_id, days_in_period HAVING COUNT(DISTINCT date) = days_in_period
), previous AS (
  SELECT SUM(starts) AS compare_period_starts, SUM(active_ends) AS compare_period_cancellations,
    SUM(passive_ends) AS compare_period_passive
  FROM previous_by_store
  HAVING COUNT(*) = (SELECT COUNT(*) FROM selected_stores)
)
SELECT period_totals.end_date, period_totals.* EXCEPT (end_date), opening.opening_active, previous.*
FROM period_totals LEFT JOIN opening ON TRUE LEFT JOIN previous ON TRUE
