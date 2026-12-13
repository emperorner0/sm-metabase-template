WITH
-- @include cohorts
rates AS (
  SELECT cohort, sm_store_id, cohort_month, cohort_size, active_customers, retention_rate,
    month_age, lifetime_revenue_per_customer, gross_profit_lifetime_value,
    LAG(retention_rate) OVER (PARTITION BY sm_store_id ORDER BY cohort_month) AS previous_rate,
    LAG(cohort_month) OVER (PARTITION BY sm_store_id ORDER BY cohort_month) AS previous_month
  FROM cohort_cells WHERE month_age = CASE {{cohort_age}}
    WHEN '3' THEN 3 WHEN '6' THEN 6 WHEN '9' THEN 9 ELSE 1 END
)
SELECT cohort, retention_rate,
  IF(DATE_DIFF(cohort_month, previous_month, MONTH) = 1, 100 * (retention_rate - previous_rate), NULL) AS point_change,
  active_customers, cohort_size, month_age, lifetime_revenue_per_customer, gross_profit_lifetime_value
FROM rates
ORDER BY cohort_month DESC, cohort
