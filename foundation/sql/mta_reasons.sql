-- @include mta_health_orders
-- Creditable orders first, then what is worth checking, then what the models leave out; together they are every order.
-- @include mta_reason_labels
SELECT reasons.label AS reason, reasons.reason_group, COUNT(o.sm_order_key) AS orders,
 SAFE_DIVIDE(COUNT(o.sm_order_key), SUM(COUNT(o.sm_order_key)) OVER ()) AS order_share, SUM(o.revenue) AS revenue
FROM reasons LEFT JOIN mta_health_orders o ON o.reason = reasons.reason
GROUP BY reasons.position, reasons.label, reasons.reason_group ORDER BY reasons.position
