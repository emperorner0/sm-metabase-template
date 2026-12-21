-- @include mta_health_orders
-- Source systems read as words, as in the App Starter (formatLabel): ga4 is Ga4. Orders with no tracked
-- journey are one row, listed last.
SELECT IF(tracked, COALESCE(CONCAT(UPPER(SUBSTR(REPLACE(TRIM(source_system), '_', ' '), 1, 1)), SUBSTR(REPLACE(TRIM(source_system), '_', ' '), 2)),
  'Unknown'), 'No tracked journey') AS source_system, COUNT(*) AS orders,
 SAFE_DIVIDE(COUNT(*), SUM(COUNT(*)) OVER ()) AS order_share, SUM(revenue) AS revenue,
 SAFE_DIVIDE(COUNTIF(visited), COUNT(*)) AS visited_share, SAFE_DIVIDE(COUNTIF(reason = 'creditable'), COUNT(*)) AS creditable_share
FROM mta_health_orders
GROUP BY 1 ORDER BY LOGICAL_OR(tracked) DESC, orders DESC, source_system
