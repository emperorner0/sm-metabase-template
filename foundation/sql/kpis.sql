WITH
-- @include summary_selected
-- @include periods
-- @include store_coverage
totals AS (
  SELECT
    periods.position,
    periods.start_date,
    SAFE_DIVIDE(SUM(IF(@valid_sales_channel, order_net_revenue, 0)), SUM(IF(@valid_sales_channel, order_count, 0))) AS net_revenue_per_summary_order,
    SUM(website_sessions) AS sessions,
-- @include summary_totals
)
-- One row per position. Keep the selection even when either baseline has a different store roster.
SELECT
  MAX(IF(position = 1, start_date, NULL)) start_date,
  MAX(IF(position = 1, net_revenue, NULL)) net_revenue,
  MAX(IF(position = 1, summary_orders, NULL)) summary_orders,
  MAX(IF(position = 1, ad_spend, NULL)) ad_spend,
  MAX(IF(position = 1, mer, NULL)) mer,
  MAX(IF(position = 1, net_revenue_per_summary_order, NULL)) net_revenue_per_summary_order,
  MAX(IF(position = 1, sessions, NULL)) sessions,
  MAX(IF(position = 2, net_revenue, NULL)) AS compare_net_revenue,
  MAX(IF(position = 2, summary_orders, NULL)) AS compare_summary_orders,
  MAX(IF(position = 2, ad_spend, NULL)) AS compare_ad_spend,
  MAX(IF(position = 2, mer, NULL)) AS compare_mer,
  MAX(IF(position = 2, net_revenue_per_summary_order, NULL)) AS compare_net_revenue_per_summary_order,
  MAX(IF(position = 2, sessions, NULL)) AS compare_sessions,
  MAX(IF(position = 3, net_revenue, NULL)) AS compare2_net_revenue,
  MAX(IF(position = 3, summary_orders, NULL)) AS compare2_summary_orders,
  MAX(IF(position = 3, ad_spend, NULL)) AS compare2_ad_spend,
  MAX(IF(position = 3, mer, NULL)) AS compare2_mer,
  MAX(IF(position = 3, net_revenue_per_summary_order, NULL)) AS compare2_net_revenue_per_summary_order,
  MAX(IF(position = 3, sessions, NULL)) AS compare2_sessions
FROM totals
LEFT JOIN store_coverage USING (position)
WHERE position = 1 OR comparable
HAVING COUNTIF(position = 1) > 0
