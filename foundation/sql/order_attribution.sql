-- @include order_evidence
FROM `DATASET.fct_order_attribution_signals`
WHERE WITH(selected_calendar AS STRUCT(DATE(order_processed_at_local_datetime) AS date), {{date}})
  -- The table is partitioned by the UTC processing time.
  AND WITH(source_date AS DATE(order_processed_at),
-- @include local_day_cover
  )
  AND (FALSE [[OR sm_order_key = {{order}}]]) [[AND {{store}}]]
ORDER BY sm_utm_final_source_priority IS NULL, sm_utm_final_source_priority, evidence_source
LIMIT 100
