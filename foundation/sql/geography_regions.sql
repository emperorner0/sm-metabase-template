WITH
-- @include orders_selected
-- @include periods
located AS (
  SELECT
    periods.position,
-- @include location
    sm_order_key,
    order_net_revenue
  FROM period_ranges periods
  JOIN `DATASET.obt_orders`
    ON DATE(`DATASET.obt_orders`.order_processed_at_local_datetime) BETWEEN periods.range_start AND periods.range_end
    AND WITH(source_date AS DATE(`DATASET.obt_orders`.order_processed_at_local_datetime),
-- @include period_cover
    )
  WHERE periods.position IN (1, 2) AND is_order_sm_valid = TRUE [[AND {{channel}}]] [[AND {{store}}]]
),
regions AS (
  SELECT position, country, region, COUNTIF(sm_order_key IS NOT NULL) AS orders, SUM(order_net_revenue) AS net_revenue
  FROM located
  WHERE TRUE [[AND UPPER(country) = UPPER(TRIM({{country}}))]]
  GROUP BY position, country, region
),
-- Every region in either period, so one that sold only in Compare with shows its decline.
selected_regions AS (
  SELECT country, region, IFNULL(orders, 0) AS orders, IFNULL(net_revenue, 0) AS net_revenue
  FROM (SELECT DISTINCT country, region FROM regions)
  LEFT JOIN (SELECT * FROM regions WHERE position = 1) USING (country, region)
)
SELECT
  selection.country,
  selection.region,
  selection.orders,
  selection.net_revenue,
  selection.net_revenue - comparison.net_revenue AS net_revenue_difference,
  SAFE_DIVIDE(selection.net_revenue, selection.orders) AS net_revenue_per_order,
  comparison.net_revenue AS compare_net_revenue,
-- @include net_revenue_change
  AS net_revenue_change
FROM selected_regions selection
LEFT JOIN regions comparison
  ON comparison.position = 2 AND comparison.country = selection.country AND comparison.region = selection.region
ORDER BY ABS(selection.net_revenue - comparison.net_revenue) DESC NULLS LAST, selection.net_revenue DESC, selection.country, selection.region
LIMIT 500
