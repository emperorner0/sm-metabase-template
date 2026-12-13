WITH eligible AS (
 SELECT DISTINCT sm_store_id, sm_order_key FROM (
  SELECT sm_store_id, sm_order_key, is_order_sm_valid, DATE(order_processed_at_local_datetime) AS date
  FROM `DATASET.obt_orders` WHERE TRUE [[AND {{store}}]]
 ) selected_calendar WHERE {{date}} AND is_order_sm_valid AND sm_order_key IS NOT NULL
), signals AS (
 -- An order processed on a selected store-local day was processed on that UTC day or the day either
 -- side. Each branch applies the date filter to one shift of the signal's UTC partition day, so
 -- BigQuery reads only those partitions rather than the store's whole signal history.
 SELECT sm_store_id, sm_order_key, sm_utm_final_source_priority, sm_marketing_channel FROM (
  SELECT s.sm_store_id, s.sm_order_key, s.sm_utm_final_source_priority, s.sm_marketing_channel,
   DATE_ADD(DATE(s.order_processed_at), INTERVAL 1 DAY) AS date
  FROM `DATASET.fct_order_attribution_signals` s) selected_calendar WHERE {{date}}
 UNION DISTINCT
 SELECT sm_store_id, sm_order_key, sm_utm_final_source_priority, sm_marketing_channel FROM (
  SELECT s.sm_store_id, s.sm_order_key, s.sm_utm_final_source_priority, s.sm_marketing_channel,
   DATE(s.order_processed_at) AS date
  FROM `DATASET.fct_order_attribution_signals` s) selected_calendar WHERE {{date}}
 UNION DISTINCT
 SELECT sm_store_id, sm_order_key, sm_utm_final_source_priority, sm_marketing_channel FROM (
  SELECT s.sm_store_id, s.sm_order_key, s.sm_utm_final_source_priority, s.sm_marketing_channel,
   DATE_SUB(DATE(s.order_processed_at), INTERVAL 1 DAY) AS date
  FROM `DATASET.fct_order_attribution_signals` s) selected_calendar WHERE {{date}}
), assignments AS (
 SELECT o.sm_store_id,o.sm_order_key,
 CASE WHEN COUNT(s.sm_order_key)=0 THEN 'No signals'
      WHEN COUNT(DISTINCT IF(s.sm_utm_final_source_priority=1,s.sm_marketing_channel,NULL))>1 THEN 'Conflicting primary channels'
      ELSE COALESCE(MAX(IF(s.sm_utm_final_source_priority=1,s.sm_marketing_channel,NULL)), 'No primary channel') END AS marketing_channel
 FROM eligible o LEFT JOIN signals s ON o.sm_store_id=s.sm_store_id AND o.sm_order_key=s.sm_order_key
 GROUP BY o.sm_store_id,o.sm_order_key
), channels AS (
 SELECT marketing_channel,COUNT(*) AS attributed_orders FROM assignments GROUP BY marketing_channel
), ranked AS (
 SELECT *, ROW_NUMBER() OVER(PARTITION BY marketing_channel IN ('No signals','No primary channel','Conflicting primary channels') ORDER BY attributed_orders DESC,marketing_channel) AS channel_rank FROM channels
), kept AS (
 -- The rollup's group key is NULL, never a channel, so a real channel of the same name stays its own row.
 SELECT IF(channel_rank>95, NULL, marketing_channel) AS kept_channel, attributed_orders FROM ranked
)
SELECT REPLACE(COALESCE(kept_channel, 'All other channels'), '_', ' ') AS marketing_channel,
 SAFE_DIVIDE(SUM(SUM(IF(kept_channel IN ('No signals','No primary channel','Conflicting primary channels'),0,attributed_orders))) OVER (),
   SUM(SUM(attributed_orders)) OVER ()) AS assigned_share, SUM(attributed_orders) AS attributed_orders, SUM(SUM(attributed_orders)) OVER () AS eligible_order_count,
 SAFE_DIVIDE(SUM(attributed_orders),SUM(SUM(attributed_orders)) OVER ()) AS share_of_orders_shown
FROM kept GROUP BY kept_channel ORDER BY kept_channel IS NULL, attributed_orders DESC, marketing_channel
