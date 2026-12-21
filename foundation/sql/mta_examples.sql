-- @include mta_health_orders
-- @include mta_reason_labels
SELECT reasons.label AS reason, o.sm_order_key AS order_key, o.source_system, o.visit_example, o.sm_utm_source_medium AS source_medium,
 o.sm_utm_campaign AS campaign, o.sm_order_referrer_domain AS referrer, o.sm_order_landing_page AS landing_page, o.revenue,
 CASE o.reason
   WHEN 'not_tracked' THEN 'Check the purchase event and order ID'
   WHEN 'purchase_only' THEN 'Check that earlier visits are tracked. A renewal has none'
   WHEN 'email_sms_only' THEN 'Review the Email/SMS breakdown'
   WHEN 'unmatched_tags' THEN 'Check visit tags with SourceMedium support'
   WHEN 'excluded_channel' THEN 'Nothing to fix if the channel is right'
   WHEN 'untagged' THEN 'Check entry links and redirects'
 END AS next_step
FROM mta_health_orders o JOIN reasons USING (reason)
WHERE o.reason != 'creditable'
QUALIFY ROW_NUMBER() OVER (PARTITION BY o.reason ORDER BY o.order_processed_at_local_datetime DESC, o.sm_order_key) <= 25
ORDER BY reasons.position, o.order_processed_at_local_datetime DESC, o.sm_order_key
