WITH
-- @include summary_selected
-- @include periods
-- Sum daily components once for the published metrics. If a warehouse publishes
-- a nonadditive definition, the installer selects exact period aggregation here.
trend_mode AS (
  SELECT {{trend_values}} = 'cumulative' AND TRUE /* @running_sums */ AS running_sums
),
days AS (
  SELECT position, start_date AS period_start, day
  FROM period_ranges, UNNEST(GENERATE_DATE_ARRAY(range_start, range_end)) day
  WHERE position IN (1, 2)
),
daily AS (
  SELECT
    running_sums, days.position,
    DATE_DIFF(days.day, days.period_start, DAY) AS day_index,
    days.day AS date,
    COUNT(selected_calendar.date) AS days_with_rows,
    SUM(IF(@valid_sales_channel, order_net_revenue, 0)) AS net_revenue,
    SUM(IF(@valid_sales_channel, order_count, 0)) AS summary_orders,
    SAFE_DIVIDE(SUM(IF(@valid_sales_channel, order_net_revenue, 0)), SUM(IF(@valid_sales_channel, order_count, 0))) AS net_revenue_per_summary_order,
    SUM(ad_spend) AS ad_spend,
    SAFE_DIVIDE(SUM(IF(@valid_sales_channel, order_net_revenue, 0)), SUM(ad_spend)) AS mer,
    SUM(website_sessions) AS sessions
  FROM days CROSS JOIN trend_mode
  LEFT JOIN (
    SELECT * FROM `DATASET.rpt_executive_summary_daily` WHERE TRUE [[AND {{channel}}]] [[AND {{store}}]]
  ) selected_calendar
    ON selected_calendar.date = days.day /* @trend_fact_day */
  GROUP BY running_sums, days.position, days.period_start, days.day
),
totals AS (
  SELECT
    position, day_index, date, running_sums, net_revenue_per_summary_order, mer,
    SUM(IF(days_with_rows > 0, net_revenue, NULL)) OVER frame net_revenue,
    SUM(IF(days_with_rows > 0, summary_orders, NULL)) OVER frame summary_orders,
    SUM(IF(days_with_rows > 0, ad_spend, NULL)) OVER frame ad_spend,
    SUM(IF(days_with_rows > 0, sessions, NULL)) OVER frame sessions
  FROM daily
  QUALIFY MAX(days_with_rows) OVER frame > 0
  WINDOW frame AS (PARTITION BY position, IF(running_sums, NULL, date) ORDER BY date ROWS UNBOUNDED PRECEDING)
),
measures AS (
  SELECT
    position, day_index, date, net_revenue, summary_orders,
    IF(running_sums, SAFE_DIVIDE(net_revenue, summary_orders), net_revenue_per_summary_order) net_revenue_per_summary_order,
    ad_spend,
    IF(running_sums, SAFE_DIVIDE(net_revenue, ad_spend), mer) mer,
    sessions
  FROM totals
)
SELECT
  selection.* EXCEPT (position, day_index),
  comparison.net_revenue AS compare_net_revenue,
  comparison.summary_orders AS compare_summary_orders,
  comparison.net_revenue_per_summary_order AS compare_net_revenue_per_summary_order,
  comparison.ad_spend AS compare_ad_spend,
  comparison.mer AS compare_mer,
  comparison.sessions AS compare_sessions
FROM measures selection
LEFT JOIN measures comparison ON comparison.position = 2 AND comparison.day_index = selection.day_index
WHERE selection.position = 1
ORDER BY selection.date
