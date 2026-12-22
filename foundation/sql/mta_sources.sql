-- @include mta_health_orders
-- Orders with no tracked journey are one row, listed last.
SELECT IF(tracked, COALESCE(source_system, 'Unknown'), 'No tracked journey') AS source_system, COUNT(*) AS orders,
 SAFE_DIVIDE(COUNT(*), SUM(COUNT(*)) OVER ()) AS order_share, SUM(revenue) AS revenue,
 SAFE_DIVIDE(COUNTIF(visited), COUNT(*)) AS visited_share, SAFE_DIVIDE(COUNTIF(reason = 'creditable'), COUNT(*)) AS creditable_share
FROM mta_health_orders
GROUP BY 1 ORDER BY LOGICAL_OR(tracked) DESC, orders DESC, source_system
