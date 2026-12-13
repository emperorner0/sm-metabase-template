-- @include order_evidence
FROM `DATASET.fct_order_attribution_signals`
WHERE {{date}} AND (FALSE [[OR sm_order_key = {{order}}]]) [[AND {{store}}]]
ORDER BY sm_utm_final_source_priority IS NULL, sm_utm_final_source_priority, evidence_source
LIMIT 100
