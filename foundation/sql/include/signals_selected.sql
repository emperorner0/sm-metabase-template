-- Attribution signals of orders processed on the selected store-local days. The table is
-- partitioned by UTC processing time, so local_day_cover reads only the UTC partitions around
-- the selected local days while the filter on the local day picks each row.
SELECT *
FROM `DATASET.fct_order_attribution_signals`
WHERE WITH(selected_calendar AS STRUCT(DATE(order_processed_at_local_datetime) AS date), {{date}})
  AND WITH(source_date AS DATE(order_processed_at),
-- @include local_day_cover
  )
