WITH -- One row per order and credited channel, regardless of repeat visits.
by_channel AS (
 SELECT sm_store_id, purchase_sm_order_key AS sm_order_key, dimension_value.marketing_channel AS channel,
   SUM(first_touch_conversion_impact.marketing_channel) AS first_weight,
   SUM(linear_conversion_impact.marketing_channel) AS linear_weight,
   SUM(last_touch_conversion_impact.marketing_channel) AS last_weight,
   COUNTIF(sm_event_name='purchase') AS purchase_events,
   MAX(IF(sm_event_name='purchase', days_to_conversion.marketing_channel, NULL)) AS lag_days
 FROM (SELECT *,DATE(purchase_local_datetime) AS date FROM `EXPERIMENTAL.obt_purchase_journeys_with_mta_models`) selected_calendar
 WHERE {{date}}
 GROUP BY 1,2,3
), paths AS (
 SELECT sm_store_id, sm_order_key,
   MAX(IF(first_weight>0,channel,NULL)) AS opener, MAX(IF(last_weight>0,channel,NULL)) AS closer,
   MAX(lag_days) AS lag_days, COUNTIF(linear_weight>0) AS channel_count,
   CASE WHEN SUM(purchase_events) != 1 THEN 'Incomplete journey'
        WHEN SUM(first_weight)=1 AND SUM(last_weight)=1 AND ABS(SUM(linear_weight)-1)<0.00001
          AND COUNTIF((first_weight>0 OR last_weight>0 OR linear_weight>0) AND NULLIF(TRIM(channel),'') IS NULL)=0 THEN 'Comparable'
        WHEN SUM(first_weight)=0 AND SUM(last_weight)=0 AND SUM(linear_weight)=0 THEN 'No channel credit'
        ELSE 'Incomplete credit' END AS journey_status
 FROM by_channel GROUP BY 1,2
),
-- @include online_orders
, selected AS (
 SELECT sm_store_id, sm_order_key, cohort, COALESCE(journey_status,'No linked journey') AS coverage,
   opener, closer, channel_count, lag_days
 FROM cohort_orders LEFT JOIN paths USING(sm_store_id,sm_order_key)
)
