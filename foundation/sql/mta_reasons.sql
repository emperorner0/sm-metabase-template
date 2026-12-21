-- @include mta_health_orders
-- Creditable orders first, then each reason in the order it applies; together they are every order.
, reasons AS (
 SELECT * FROM UNNEST([
   STRUCT(1 AS position, 'creditable' AS reason, 'Creditable to a channel' AS label),
   (2, 'not_tracked', 'No tracked journey'), (3, 'purchase_only', 'Only the purchase was recorded'),
   (4, 'email_sms_only', 'Email or SMS, no creditable channel'), (5, 'unmatched_tags', 'Tagged, but no channel rule matches'),
   (6, 'excluded_channel', 'A channel the models never credit'), (7, 'untagged', 'Only untagged visits')])
)
SELECT reasons.label AS reason, COUNT(o.sm_order_key) AS orders,
 SAFE_DIVIDE(COUNT(o.sm_order_key), SUM(COUNT(o.sm_order_key)) OVER ()) AS order_share, SUM(o.revenue) AS revenue
FROM reasons LEFT JOIN mta_health_orders o ON o.reason = reasons.reason
GROUP BY reasons.position, reasons.label ORDER BY reasons.position
