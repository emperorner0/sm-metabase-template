-- The latest published data date of each table the dashboards read (`expected`), worst first.
-- With several stores, the oldest store's latest date, fresh only when every store is. A table
-- with no dictionary row is listed first with no date; Data availability says why.
SELECT
  expected.table_name AS source_table,
  MIN(dictionary.table_last_data_date) AS latest_data_date,
  LOGICAL_AND(dictionary.table_has_fresh_data_14d) AS fresh_within_14_days,
  ANY_VALUE(dictionary.table_description) AS table_description
FROM expected
LEFT JOIN (SELECT * FROM `METADATA.dim_data_dictionary` WHERE TRUE [[AND {{store}}]]) dictionary
  ON dictionary.table_name = expected.table_name AND dictionary.dataset_name = expected.dataset_name
GROUP BY source_table
ORDER BY latest_data_date, source_table
