-- Attribution signals of orders processed on the selected store-local days. A store-local day is the
-- signal's UTC partition day or the day either side. Each branch applies the Date filter to one shift
-- of the UTC day and keeps the rows whose local day is that shift, so BigQuery reads only those
-- partitions rather than the whole signal history, and each row comes from exactly one branch. The
-- outer Date filter on the local day changes no row; BigQuery can prune more partitions with it.
SELECT * EXCEPT(date) FROM (
 SELECT *, DATE(order_processed_at_local_datetime) AS date FROM (
  SELECT * EXCEPT(date) FROM (
   SELECT *, DATE_ADD(DATE(order_processed_at), INTERVAL 1 DAY) AS date FROM `DATASET.fct_order_attribution_signals`
  ) selected_calendar WHERE {{date}} AND DATE(order_processed_at_local_datetime) = selected_calendar.date
  UNION ALL
  SELECT * EXCEPT(date) FROM (
   SELECT *, DATE(order_processed_at) AS date FROM `DATASET.fct_order_attribution_signals`
  ) selected_calendar WHERE {{date}} AND DATE(order_processed_at_local_datetime) = selected_calendar.date
  UNION ALL
  SELECT * EXCEPT(date) FROM (
   SELECT *, DATE_SUB(DATE(order_processed_at), INTERVAL 1 DAY) AS date FROM `DATASET.fct_order_attribution_signals`
  ) selected_calendar WHERE {{date}} AND DATE(order_processed_at_local_datetime) = selected_calendar.date
 )
) selected_calendar WHERE {{date}}
