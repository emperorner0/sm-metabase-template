-- @include mta_health_orders
-- Creditable orders first, then each reason in the order it applies; together they are every order.
-- @include mta_reason_labels
SELECT reasons.label AS reason, COUNT(o.sm_order_key) AS orders,
 SAFE_DIVIDE(COUNT(o.sm_order_key), SUM(COUNT(o.sm_order_key)) OVER ()) AS order_share, SUM(o.revenue) AS revenue
FROM reasons LEFT JOIN mta_health_orders o ON o.reason = reasons.reason
GROUP BY reasons.position, reasons.label ORDER BY reasons.position
