-- @include online_journeys
, evidence AS (
 SELECT sm_store_id,sm_order_key,
 CASE WHEN COUNT(DISTINCT IF(sm_utm_final_source_priority=1,sm_marketing_channel,NULL))>1
       THEN 'Conflicting primary channels'
      ELSE COALESCE(MAX(IF(sm_utm_final_source_priority=1,sm_marketing_channel,NULL)), 'No primary channel') END AS primary_channel,
 COUNTIF(evidence_type='zero_party_candidate' AND evidence_source='pps_response' AND NULLIF(TRIM(attribution_signal_parsed),'') IS NOT NULL)>0 AS survey,
 COUNTIF(evidence_type='order_discount_code')>0 AS discount
 FROM (SELECT *,DATE(order_processed_at_local_datetime) AS date FROM `DATASET.fct_order_attribution_signals`) selected_calendar WHERE {{date}} GROUP BY 1,2
)
SELECT COALESCE(primary_channel,'No signals') AS primary_label, IF(coverage='Comparable',opener,coverage) AS discovery,
 COUNT(*) AS orders, COUNTIF(COALESCE(survey,FALSE)) AS survey_orders, COUNTIF(COALESCE(discount,FALSE)) AS discount_orders, MAX(sm_order_key) AS order_key
FROM selected LEFT JOIN evidence USING(sm_store_id,sm_order_key)
GROUP BY 1,2 ORDER BY orders DESC,primary_label,discovery LIMIT 100
