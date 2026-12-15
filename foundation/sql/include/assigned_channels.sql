WITH eligible AS (
 SELECT DISTINCT sm_store_id, sm_order_key FROM (
  SELECT sm_store_id, sm_order_key, is_order_sm_valid, DATE(order_processed_at_local_datetime) AS date
  FROM `DATASET.obt_orders` WHERE TRUE [[AND {{store}}]]
 ) selected_calendar WHERE {{date}} AND is_order_sm_valid AND sm_order_key IS NOT NULL
), signals AS (
 -- One row per signal, so an order's signals can repeat a channel. Assignments below only test
 -- whether an order has signals and read its distinct or greatest primary channel.
 SELECT sm_store_id, sm_order_key, sm_utm_final_source_priority, sm_marketing_channel FROM (
-- @include signals_selected
 )
), assignments AS (
 SELECT o.sm_store_id,o.sm_order_key,
 CASE WHEN COUNT(s.sm_order_key)=0 THEN 'No signals'
      WHEN COUNT(DISTINCT IF(s.sm_utm_final_source_priority=1,s.sm_marketing_channel,NULL))>1 THEN 'Conflicting primary channels'
      ELSE COALESCE(MAX(IF(s.sm_utm_final_source_priority=1,s.sm_marketing_channel,NULL)), 'No primary channel') END AS marketing_channel
 FROM eligible o LEFT JOIN signals s ON o.sm_store_id=s.sm_store_id AND o.sm_order_key=s.sm_order_key
 GROUP BY o.sm_store_id,o.sm_order_key
), channels AS (
 SELECT marketing_channel,COUNT(*) AS attributed_orders FROM assignments GROUP BY marketing_channel
), shares AS (
 SELECT *,
  SAFE_DIVIDE(SUM(IF(marketing_channel IN ('No signals','No primary channel','Conflicting primary channels'),0,attributed_orders)) OVER (),
              SUM(attributed_orders) OVER ()) AS assigned_share,
  SAFE_DIVIDE(SUM(IF(marketing_channel IN ('(none)','(other)'),attributed_orders,0)) OVER (),
              SUM(attributed_orders) OVER ()) AS placeholder_share
 FROM channels
)
