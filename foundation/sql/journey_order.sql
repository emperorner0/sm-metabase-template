WITH
-- @include online_orders
-- @include order_evidence
FROM (
 SELECT *, DATE(order_processed_at_local_datetime) AS date
 FROM `DATASET.fct_order_attribution_signals`
 WHERE FALSE [[OR sm_order_key = {{journey_example}}]]
) selected_calendar
WHERE {{date}} AND EXISTS (
 SELECT 1 FROM cohort_orders o
 WHERE o.sm_store_id = selected_calendar.sm_store_id AND o.sm_order_key = selected_calendar.sm_order_key
)
ORDER BY sm_utm_final_source_priority IS NULL, sm_utm_final_source_priority, evidence_source
LIMIT 100
