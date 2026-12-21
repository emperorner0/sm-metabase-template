-- @include mta_journeys
, credited AS (
 SELECT COALESCE(touch_value, 'Unknown') AS dimension_value,
  SUM(first_revenue) AS first_revenue, SUM(linear_revenue) AS linear_revenue, SUM(last_revenue) AS last_revenue,
  SUM(first_conversions) AS first_conversions, SUM(linear_conversions) AS linear_conversions, SUM(last_conversions) AS last_conversions
 FROM mta_touches JOIN mta_selected USING (sm_store_id, purchase_sm_order_key)
 WHERE NOT is_purchase
 GROUP BY 1
 HAVING first_conversions > 0 OR linear_conversions > 0 OR last_conversions > 0
), ranked AS (
 SELECT *, ROW_NUMBER() OVER (ORDER BY linear_revenue DESC, dimension_value) AS value_rank, COUNT(*) OVER () AS value_count FROM credited
)
-- The rollup's group key is NULL, never a value, so a real value of the same name stays its own row.
SELECT COALESCE(kept_value, 'All other values') AS dimension_value,
 SUM(first_revenue) AS first_revenue, SUM(linear_revenue) AS linear_revenue, SUM(last_revenue) AS last_revenue,
 IFNULL(SUM(last_revenue), 0) - IFNULL(SUM(first_revenue), 0) AS first_to_last_change,
 SUM(first_conversions) AS first_conversions, SUM(linear_conversions) AS linear_conversions, SUM(last_conversions) AS last_conversions
FROM (SELECT *, IF(value_count > 100 AND value_rank > 99, NULL, dimension_value) AS kept_value FROM ranked)
GROUP BY kept_value ORDER BY MIN(value_rank)
