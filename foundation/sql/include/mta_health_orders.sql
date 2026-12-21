WITH -- Attribution health's population, as in the App Starter (src/features/mta/health-sql.ts): valid Online DTC
-- orders by processed date, each with its tracked purchase journey when there is one, and one reason when no
-- channel can be credited. The Date filter selects processed dates for orders and purchase dates for journeys,
-- which are the same day for these orders.
mta_health_touches AS (
 SELECT sm_store_id, purchase_sm_order_key AS sm_order_key, IFNULL(sm_event_name = 'purchase', FALSE) AS is_purchase,
   source_system, sm_is_purchase_attributable_by AS attributable_by,
   IFNULL(is_valid_touch.marketing_channel_all, FALSE) AS channel_touch, dimension_value.marketing_channel AS channel,
   -- A tag is trimmed and lower-cased; empty and (not set) are no tag, so a touch with only them is untagged.
   NULLIF(NULLIF(LOWER(TRIM(attribution_metadata.event_utm_source)), ''), '(not set)') AS utm_source,
   NULLIF(NULLIF(LOWER(TRIM(attribution_metadata.event_utm_medium)), ''), '(not set)') AS utm_medium,
   NULLIF(NULLIF(LOWER(TRIM(attribution_metadata.event_referrer_domain)), ''), '(not set)') AS referrer
 FROM (SELECT *, DATE(purchase_local_datetime) AS date FROM `EXPERIMENTAL.obt_purchase_journeys_with_mta_models`) selected_calendar
 WHERE {{date}}
), mta_health_purchases AS (
 -- One row per tracked purchase. Reasons apply in this order, so each order has one: unmatched means no
 -- channel rule matched a tagged touch, (other); excluded means a channel the models leave out, such as brand search.
 SELECT sm_store_id, sm_order_key, MAX(IF(is_purchase, source_system, NULL)) AS source_system,
   IFNULL(LOGICAL_OR(is_purchase AND attributable_by.marketing_channels), FALSE) AS by_marketing_channel,
   IFNULL(LOGICAL_OR(is_purchase AND attributable_by.ads), FALSE) AS by_ad,
   IFNULL(LOGICAL_OR(is_purchase AND attributable_by.campaigns), FALSE) AS by_campaign,
   IFNULL(LOGICAL_OR(is_purchase AND attributable_by.ad_groups), FALSE) AS by_ad_group,
   IFNULL(LOGICAL_OR(is_purchase AND attributable_by.landing_pages), FALSE) AS by_landing_page,
   IFNULL(LOGICAL_OR(is_purchase AND attributable_by.email_sms), FALSE) AS by_email_sms,
   COUNTIF(NOT is_purchase) > 0 AS multi_touch,
   CASE WHEN IFNULL(LOGICAL_OR(is_purchase AND attributable_by.marketing_channels), FALSE) THEN 'creditable'
     WHEN COUNTIF(NOT is_purchase) = 0 THEN 'purchase_only'
     WHEN LOGICAL_OR(NOT is_purchase AND channel_touch) THEN 'email_sms_only'
     WHEN LOGICAL_OR(NOT is_purchase AND unmatched) THEN 'unmatched_tags'
     WHEN LOGICAL_OR(NOT is_purchase AND excluded) THEN 'excluded_channel'
     ELSE 'untagged' END AS reason
 FROM (SELECT *, IFNULL(channel = '(other)' AND COALESCE(utm_source, utm_medium, referrer) IS NOT NULL, FALSE) AS unmatched,
     IFNULL(channel NOT IN ('(none)', '(other)'), FALSE) AND NOT channel_touch AS excluded
   FROM mta_health_touches) touches
 WHERE sm_order_key IS NOT NULL GROUP BY 1, 2 HAVING COUNTIF(is_purchase) > 0
), mta_health_online AS (
 SELECT sm_store_id, sm_order_key, order_net_revenue AS revenue,
   -- A renewal is a repeat order that is a recurring subscription order, Order journeys' Repeat recurring; an
   -- order missing either field is not one.
   IFNULL(sm_valid_order_index > 1 AND is_recurring_subscription_order, FALSE) AS renewal
 FROM (SELECT *, DATE(order_processed_at_local_datetime) AS date FROM `DATASET.obt_orders` WHERE TRUE [[AND {{store}}]]) selected_calendar
 WHERE {{date}} AND sm_channel = 'online_dtc' AND is_order_sm_valid AND sm_order_key IS NOT NULL
), mta_health_all AS (
 -- Revenue is the order's net revenue, so untracked orders count too.
 SELECT o.sm_store_id, o.sm_order_key, o.revenue, o.renewal, p.sm_order_key IS NOT NULL AS tracked, p.source_system,
   IFNULL(p.by_marketing_channel, FALSE) AS by_marketing_channel, IFNULL(p.by_ad, FALSE) AS by_ad,
   IFNULL(p.by_campaign, FALSE) AS by_campaign, IFNULL(p.by_ad_group, FALSE) AS by_ad_group,
   IFNULL(p.by_landing_page, FALSE) AS by_landing_page, IFNULL(p.by_email_sms, FALSE) AS by_email_sms,
   IFNULL(p.multi_touch, FALSE) AS multi_touch, IFNULL(p.reason, 'not_tracked') AS reason
 FROM mta_health_online o LEFT JOIN mta_health_purchases p ON p.sm_store_id = o.sm_store_id AND p.sm_order_key = o.sm_order_key
), mta_health_orders AS (
 -- Subscription renewals are left out unless the Subscription renewals filter includes them.
 SELECT * FROM mta_health_all WHERE {{mta_renewals}} = 'include' OR NOT renewal
)
