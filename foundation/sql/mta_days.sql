-- @include mta_journeys
, by_first AS (
 SELECT COALESCE(first_value, 'Unknown') AS first_value, COUNT(*) AS purchases,
  AVG(days_to_conversion) AS average_days, SUM(purchase_revenue) AS revenue
 FROM mta_selected GROUP BY 1
), ranked AS (
 SELECT *, ROW_NUMBER() OVER (ORDER BY purchases DESC, first_value) AS value_rank, COUNT(*) OVER () AS value_count FROM by_first
)
-- The rollup averages its journeys, not its rows' averages.
SELECT COALESCE(kept_value, 'All other values') AS first_value, SUM(purchases) AS purchases,
 SAFE_DIVIDE(SUM(average_days * purchases), SUM(IF(average_days IS NULL, 0, purchases))) AS average_days, SUM(revenue) AS revenue
FROM (SELECT *, IF(value_count > 100 AND value_rank > 99, NULL, first_value) AS kept_value FROM ranked)
GROUP BY kept_value ORDER BY MIN(value_rank)
