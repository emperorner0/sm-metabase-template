online AS (
 SELECT sm_store_id, sm_order_key,
   CASE WHEN sm_valid_order_index=1 THEN 'First purchase'
        WHEN sm_valid_order_index>1 AND is_recurring_subscription_order THEN 'Repeat recurring'
        WHEN sm_valid_order_index>1 AND NOT is_recurring_subscription_order THEN 'Repeat other'
        ELSE 'Unknown' END AS cohort
 FROM (SELECT *,DATE(order_processed_at_local_datetime) AS date FROM `DATASET.obt_orders` WHERE TRUE [[AND {{store}}]]) selected_calendar
 WHERE {{date}} AND sm_channel='online_dtc' AND is_order_sm_valid AND sm_order_key IS NOT NULL
),
cohort_orders AS (
 SELECT * FROM online WHERE ({{journey_cohort}}='All online' OR cohort={{journey_cohort}})
)
