-- @include mta_health_orders
, by_dimension AS (
 SELECT 1 AS position, 'All orders' AS dimension, COUNT(*) AS orders, SUM(revenue) AS revenue FROM mta_health_orders
 UNION ALL SELECT 2, 'Tracked journey', COUNTIF(tracked), SUM(IF(tracked, revenue, 0)) FROM mta_health_orders
 UNION ALL SELECT 3, 'With a visit before purchase', COUNTIF(visited), SUM(IF(visited, revenue, 0)) FROM mta_health_orders
 UNION ALL SELECT 4, 'Marketing channel', COUNTIF(by_marketing_channel), SUM(IF(by_marketing_channel, revenue, 0)) FROM mta_health_orders
 UNION ALL SELECT 5, 'Ad', COUNTIF(by_ad), SUM(IF(by_ad, revenue, 0)) FROM mta_health_orders
 UNION ALL SELECT 6, 'Campaign', COUNTIF(by_campaign), SUM(IF(by_campaign, revenue, 0)) FROM mta_health_orders
 UNION ALL SELECT 7, 'Ad group', COUNTIF(by_ad_group), SUM(IF(by_ad_group, revenue, 0)) FROM mta_health_orders
 UNION ALL SELECT 8, 'Landing page', COUNTIF(by_landing_page), SUM(IF(by_landing_page, revenue, 0)) FROM mta_health_orders
 UNION ALL SELECT 9, 'Email/SMS', COUNTIF(by_email_sms), SUM(IF(by_email_sms, revenue, 0)) FROM mta_health_orders
)
SELECT dimension, orders, SAFE_DIVIDE(orders, MAX(IF(position = 1, orders, NULL)) OVER ()) AS order_share,
 revenue, SAFE_DIVIDE(revenue, MAX(IF(position = 1, revenue, NULL)) OVER ()) AS revenue_share
FROM by_dimension ORDER BY position
