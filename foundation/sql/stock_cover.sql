WITH positions AS (SELECT * FROM (
-- @include observed_inventory
) WHERE sm_product_variant_key IS NOT NULL),
stock AS (SELECT sm_store_id,sm_product_variant_key,MAX(product_title) AS product,
 COALESCE(MAX(NULLIF(TRIM(product_variant_title), '')), MAX(NULLIF(TRIM(sku), '')), sm_product_variant_key) AS variant,
 SUM(inventory_quantity_available) AS available_units,
 CASE WHEN COUNTIF(before_sales) = COUNT(*) THEN 'Before sales window'
      WHEN COUNTIF(before_sales) > 0 THEN 'Includes older stock records'
      WHEN COUNT(inventory_snapshot_at) < COUNT(*) THEN 'Date unknown'
      ELSE 'Since window start' END AS stock_timing
 FROM positions GROUP BY 1,2),
-- Sales count toward cover only through the source systems that hold the variant's eligible stock.
stock_sources AS (SELECT DISTINCT sm_store_id,sm_product_variant_key,source_system FROM positions),
sales AS (SELECT l.sm_store_id,l.sm_product_variant_key,
 SUM(IF(src.source_system IS NOT NULL, l.order_line_quantity, 0)) AS sold_units,
 SUM(IF(src.source_system IS NULL, l.order_line_quantity, 0)) AS other_source_units
 FROM `DATASET.obt_order_lines` l JOIN stock USING(sm_store_id,sm_product_variant_key)
 LEFT JOIN stock_sources src ON src.sm_store_id=l.sm_store_id AND src.sm_product_variant_key=l.sm_product_variant_key AND src.source_system=l.source_system
 WHERE l.is_order_sm_valid
 AND DATE(l.order_processed_at_local_datetime) BETWEEN DATE_SUB(CURRENT_DATE('REPORTING_TIME_ZONE'), INTERVAL 28 DAY) AND DATE_SUB(CURRENT_DATE('REPORTING_TIME_ZONE'), INTERVAL 1 DAY)
 GROUP BY 1,2)
SELECT sm_store_id AS store_id, product,variant,sm_product_variant_key AS variant_key,available_units,COALESCE(sold_units,0) AS sold_units,
 COALESCE(other_source_units,0) AS other_source_units,
 ROUND(SAFE_DIVIDE(GREATEST(available_units, 0)*28,IF(sold_units>0,sold_units,NULL)),1) AS cover_days, stock_timing,
 CASE WHEN COALESCE(sold_units,0)>0 THEN 'Sales observed' WHEN COALESCE(other_source_units,0)>0 THEN 'Sold only through other sources'
   ELSE 'No recent sales' END AS sales_status
FROM stock LEFT JOIN sales USING(sm_store_id,sm_product_variant_key) ORDER BY cover_days ASC NULLS LAST,product,variant_key LIMIT 100
