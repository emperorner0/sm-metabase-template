-- @include mta_order_scope
, endpoints AS (
 SELECT sm_store_id, purchase_sm_order_key AS sm_order_key,
  MAX(IF(sm_event_name != 'purchase' AND last_touch_conversion_impact.marketing_channel = 1,
    NULLIF(TRIM(dimension_value.marketing_channel), ''), NULL)) AS last_channel
 FROM (SELECT *, DATE(purchase_local_datetime) AS date FROM `EXPERIMENTAL.obt_purchase_journeys_with_mta_models`) selected_calendar
 WHERE {{date}} GROUP BY 1, 2
 HAVING COUNTIF(sm_event_name = 'purchase') = 1
    AND LOGICAL_OR(sm_event_name = 'purchase' AND sm_is_purchase_attributable_by.marketing_channels)
    AND COUNTIF(sm_event_name != 'purchase' AND last_touch_conversion_impact.marketing_channel = 1) = 1
), winners AS (
 -- (none), a direct visit, and (other), a tag no channel rule matched, name no channel.
 SELECT sm_store_id, sm_order_key,
  IF(COUNT(*) = 1, MAX(IF(TRIM(sm_marketing_channel) IN ('', '(none)', '(other)'), NULL, TRIM(sm_marketing_channel))), NULL) AS winner
 FROM (
-- @include signals_selected
 ) signals WHERE sm_utm_final_source_priority = 1 GROUP BY 1, 2
), credited AS (
 -- Every channel a journey in the dates credits with a last touch, whatever the order filters. An order
 -- source outside it could not have matched.
 SELECT DISTINCT sm_store_id, last_channel AS winner, TRUE AS is_credited FROM endpoints
), compared AS (
 -- Channels read as words, as in Model analysis.
 SELECT o.sm_order_key, o.revenue, CONCAT(UPPER(SUBSTR(REPLACE(TRIM(winner), '_', ' '), 1, 1)), SUBSTR(REPLACE(TRIM(winner), '_', ' '), 2)) AS order_source,
  CONCAT(UPPER(SUBSTR(REPLACE(TRIM(last_channel), '_', ' '), 1, 1)), SUBSTR(REPLACE(TRIM(last_channel), '_', ' '), 2)) AS journey_last,
  CASE WHEN last_channel IS NULL THEN 'No journey credit'
    WHEN winner IS NULL THEN 'No clear order source'
    WHEN winner = last_channel THEN 'Same channel'
    WHEN is_credited THEN 'Different channel' ELSE "Order source the models don't credit" END AS comparison
 FROM mta_scope o LEFT JOIN endpoints USING (sm_store_id, sm_order_key) LEFT JOIN winners USING (sm_store_id, sm_order_key)
  LEFT JOIN credited USING (sm_store_id, winner)
)
SELECT comparison, COUNT(*) OVER (PARTITION BY comparison) AS orders,
 SUM(revenue) OVER (PARTITION BY comparison) AS revenue,
 sm_order_key AS order_key, order_source, journey_last
FROM compared
QUALIFY ROW_NUMBER() OVER (PARTITION BY comparison ORDER BY sm_order_key) = 1
ORDER BY orders DESC, comparison
