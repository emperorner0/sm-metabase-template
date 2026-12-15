WITH
-- @include online_orders
-- @include order_evidence
FROM (
-- @include signals_selected
) signals
WHERE (FALSE [[OR sm_order_key = {{journey_example}}]]) AND EXISTS (
 SELECT 1 FROM cohort_orders o
 WHERE o.sm_store_id = signals.sm_store_id AND o.sm_order_key = signals.sm_order_key
)
ORDER BY sm_utm_final_source_priority IS NULL, sm_utm_final_source_priority, evidence_source
LIMIT 100
