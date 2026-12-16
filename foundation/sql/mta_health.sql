WITH purchases AS (
 -- Purchase rows only, so each order counts once.
 SELECT purchase_order_revenue AS revenue, sm_is_purchase_attributable_by
 FROM `EXPERIMENTAL.obt_purchase_journeys_with_mta_models`
 WHERE sm_event_name = 'purchase' [[AND {{store}}]] AND {{date}}
), by_dimension AS (
 SELECT 1 AS position, 'All tracked purchases' AS dimension, COUNT(*) AS purchases, SUM(revenue) AS revenue FROM purchases
 UNION ALL SELECT 2, 'Marketing channel', COUNTIF(sm_is_purchase_attributable_by.marketing_channels), SUM(IF(sm_is_purchase_attributable_by.marketing_channels, revenue, 0)) FROM purchases
 UNION ALL SELECT 3, 'Ad', COUNTIF(sm_is_purchase_attributable_by.ads), SUM(IF(sm_is_purchase_attributable_by.ads, revenue, 0)) FROM purchases
 UNION ALL SELECT 4, 'Campaign', COUNTIF(sm_is_purchase_attributable_by.campaigns), SUM(IF(sm_is_purchase_attributable_by.campaigns, revenue, 0)) FROM purchases
 UNION ALL SELECT 5, 'Ad group', COUNTIF(sm_is_purchase_attributable_by.ad_groups), SUM(IF(sm_is_purchase_attributable_by.ad_groups, revenue, 0)) FROM purchases
 UNION ALL SELECT 6, 'Landing page', COUNTIF(sm_is_purchase_attributable_by.landing_pages), SUM(IF(sm_is_purchase_attributable_by.landing_pages, revenue, 0)) FROM purchases
 UNION ALL SELECT 7, 'Email/SMS', COUNTIF(sm_is_purchase_attributable_by.email_sms), SUM(IF(sm_is_purchase_attributable_by.email_sms, revenue, 0)) FROM purchases
)
SELECT dimension, purchases, SAFE_DIVIDE(purchases, MAX(IF(position = 1, purchases, NULL)) OVER ()) AS purchase_share,
 revenue, SAFE_DIVIDE(revenue, MAX(IF(position = 1, revenue, NULL)) OVER ()) AS revenue_share
FROM by_dimension ORDER BY position
