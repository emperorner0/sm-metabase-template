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
countries AS (
  SELECT position, country, COUNTIF(sm_order_key IS NOT NULL) AS orders, SUM(order_net_revenue) AS net_revenue
  FROM located
  GROUP BY position, country
),
-- Every country in either period, so one that sold only in Compare with shows its decline.
selected_countries AS (
  SELECT country, IFNULL(orders, 0) AS orders, IFNULL(net_revenue, 0) AS net_revenue
  FROM (SELECT DISTINCT country FROM countries)
  LEFT JOIN (SELECT * FROM countries WHERE position = 1) USING (country)
)
SELECT
  selection.country,
  selection.orders,
  -- The map shades only countries with orders in the selection; one seen only in Compare with stays blank.
  NULLIF(selection.orders, 0) AS map_orders,
  selection.net_revenue,
  selection.net_revenue - comparison.net_revenue AS net_revenue_difference,
  SAFE_DIVIDE(selection.net_revenue, selection.orders) AS net_revenue_per_order,
  SAFE_DIVIDE(selection.net_revenue, SUM(selection.net_revenue) OVER ()) AS share_of_net_revenue,
  comparison.net_revenue AS compare_net_revenue,
-- @include net_revenue_change
  AS net_revenue_change
FROM selected_countries selection
LEFT JOIN countries comparison ON comparison.position = 2 AND comparison.country = selection.country
ORDER BY ABS(selection.net_revenue - comparison.net_revenue) DESC NULLS LAST, selection.net_revenue DESC, selection.country
