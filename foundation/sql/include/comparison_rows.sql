WITH
-- @include summary_selected
-- @include periods
-- @include store_coverage
totals AS (
  SELECT
    periods.position,
    SUM(IF(sm_channel IN ('online_dtc', 'amazon', 'retail', 'wholesale', 'tiktok_shop', 'walmart.com', 'target.com', 'ebay', 'etsy', 'shopify_marketplace_connect_unknown_marketplace'), order_net_revenue, 0)) AS net_revenue,
    SUM(IF(sm_channel IN ('online_dtc', 'amazon', 'retail', 'wholesale', 'tiktok_shop', 'walmart.com', 'target.com', 'ebay', 'etsy', 'shopify_marketplace_connect_unknown_marketplace'), order_count, 0)) AS summary_orders,
    SUM(ad_spend) AS ad_spend,
    SAFE_DIVIDE(SUM(IF(sm_channel IN ('online_dtc', 'amazon', 'retail', 'wholesale', 'tiktok_shop', 'walmart.com', 'target.com', 'ebay', 'etsy', 'shopify_marketplace_connect_unknown_marketplace'), order_net_revenue, 0)), SUM(ad_spend)) AS mer
  FROM period_ranges periods
  JOIN `DATASET.rpt_executive_summary_daily`
    ON `DATASET.rpt_executive_summary_daily`.date BETWEEN periods.range_start AND periods.range_end
  WHERE TRUE [[AND {{channel}}]] [[AND {{store}}]]
  GROUP BY periods.position
),
chosen AS (SELECT * FROM totals WHERE position = 1),
comparison_rows AS (
  SELECT
    periods.position,
    IF(NOT comparable AND totals.net_revenue IS NOT NULL AND chosen.net_revenue IS NOT NULL,
      CONCAT(periods.label, ' (different store coverage)'), periods.label) AS period,
    comparable,
    periods.start_date,
    periods.end_date,
    totals.net_revenue AS period_net_revenue,
    IF(comparable AND totals.net_revenue > 0, SAFE_DIVIDE(chosen.net_revenue, totals.net_revenue) - 1, NULL) AS net_revenue_change,
    totals.summary_orders AS period_summary_orders,
    IF(comparable AND totals.summary_orders > 0, SAFE_DIVIDE(chosen.summary_orders, totals.summary_orders) - 1, NULL) AS summary_orders_change,
    totals.ad_spend AS period_ad_spend,
    IF(comparable AND totals.ad_spend > 0, SAFE_DIVIDE(chosen.ad_spend, totals.ad_spend) - 1, NULL) AS ad_spend_change,
    totals.mer AS period_mer,
    IF(comparable AND totals.mer > 0, SAFE_DIVIDE(chosen.mer, totals.mer) - 1, NULL) AS mer_change
  FROM periods
  LEFT JOIN totals USING (position)
  LEFT JOIN store_coverage USING (position)
  LEFT JOIN chosen ON TRUE
)
