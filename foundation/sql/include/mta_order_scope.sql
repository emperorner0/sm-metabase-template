-- One row per valid Online DTC order. All order filters run before the journey join.
WITH mta_scope AS (
 SELECT sm_store_id, sm_order_key, order_net_revenue AS revenue, order_processed_at_local_datetime,
   sm_utm_source_medium, sm_utm_campaign, sm_order_landing_page, sm_order_referrer_domain
 FROM (SELECT *, DATE(order_processed_at_local_datetime) AS date FROM `DATASET.obt_orders` WHERE TRUE [[AND {{store}}]]) selected_calendar
 WHERE {{date}} AND sm_channel = 'online_dtc' AND is_order_sm_valid AND sm_order_key IS NOT NULL
   AND ({{mta_renewals}} = 'include' [[OR {{mta_subscription}} = 'recurring']] OR NOT IFNULL(sm_valid_order_index > 1 AND is_recurring_subscription_order, FALSE))
   [[AND CASE {{mta_purchase}} WHEN 'first' THEN sm_valid_order_index = 1 WHEN 'repeat' THEN sm_valid_order_index > 1 END]]
   [[AND CASE {{mta_subscription}} WHEN 'first' THEN is_first_subscription_order WHEN 'recurring' THEN is_recurring_subscription_order
      WHEN 'once' THEN sm_order_type = 'One-time' END]]
   [[AND {{mta_cart}} = 'mixed' AND sm_order_type = 'Subscription & One-time']]
   [[AND ({{mta_response}} = 'missing') = (NULLIF(TRIM(sm_zero_party_attribution_source), '') IS NULL)]]
   [[AND STRPOS(LOWER(sm_zero_party_attribution_source), LOWER({{mta_survey}})) > 0]]
   [[AND STRPOS(LOWER(sm_order_referrer_domain), LOWER({{mta_referrer}})) > 0]]
   [[AND STRPOS(LOWER(sm_order_landing_page), LOWER({{mta_landing}})) > 0]]
   [[AND ({{mta_none}} = 'only') = (LOWER(REGEXP_REPLACE(IFNULL(sm_utm_source_medium, ''), r'\s+', '')) = '(none)/(none)')]]
   [[AND ({{mta_direct}} = 'only') = (LOWER(REGEXP_REPLACE(IFNULL(sm_utm_source_medium, ''), r'\s+', '')) = '(direct)/(none)')]]
   [[AND ({{mta_unset}} = 'only') = (LOWER(TRIM(IFNULL(sm_utm_campaign, ''))) = '(not set)')]]
)
