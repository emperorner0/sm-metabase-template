WITH upcoming AS (
 SELECT sm_store_id,subscription_id,platform,subscription_next_charge_scheduled_date,subscription_quantity
 FROM `DATASET.dim_subscriptions`
 LEFT JOIN STORE_CALENDAR_ROSTER USING (sm_store_id) WHERE TRUE [[AND {{store}}]] AND is_active AND subscription_quantity>0 AND subscription_next_charge_scheduled_date BETWEEN STORE_LOCAL_TODAY AND DATE_ADD(STORE_LOCAL_TODAY, INTERVAL 29 DAY)
), demand AS (
 SELECT u.sm_store_id,s.sm_product_variant_key,COALESCE(s.product_title,'Unmatched subscription product') AS product,
 MAX(NULLIF(TRIM(s.sku), '')) AS sku,
 SUM(u.subscription_quantity) AS due_units, MIN(u.subscription_next_charge_scheduled_date) AS next_due
 FROM upcoming u LEFT JOIN `DATASET.obt_subscriptions` s USING(sm_store_id,platform,subscription_id)
 GROUP BY 1,2,3
), stock AS (
 -- A variant reads as its stock title, then its stock SKU, then its subscription SKU; the key shows only when none exists.
 SELECT sm_store_id,sm_product_variant_key,COALESCE(MAX(NULLIF(TRIM(product_variant_title), '')), MAX(NULLIF(TRIM(sku), ''))) AS variant_label,
  IF(COUNT(DISTINCT NULLIF(TRIM(sku), '')) = 1, MAX(NULLIF(TRIM(sku), '')), NULL) AS stock_sku,
  SUM(inventory_quantity_available) AS available_units FROM (
  SELECT * FROM `DATASET.obt_inventory_positions` WHERE sm_store_id IN (SELECT DISTINCT sm_store_id FROM upcoming)
  -- @include inventory_eligibility
 ) WHERE sm_product_variant_key IS NOT NULL GROUP BY 1,2
), variants AS (
 SELECT sm_store_id,sm_product_variant_key,MAX(product) AS product,MAX(sku) AS sku,SUM(due_units) AS due_units, MIN(next_due) AS next_due FROM demand GROUP BY sm_store_id, sm_product_variant_key, IF(sm_product_variant_key IS NULL, demand.product, NULL)
)
SELECT sm_store_id AS store_id, product,IF(sm_product_variant_key IS NULL,NULL,COALESCE(variant_label,sku,sm_product_variant_key)) AS variant,sm_product_variant_key AS variant_key,due_units,available_units,GREATEST(due_units-available_units,0) AS short_units,
 CASE WHEN sm_product_variant_key IS NULL THEN 'Unknown · variant unmatched'
      WHEN available_units IS NULL THEN 'Unknown · no eligible stock position'
      WHEN due_units > available_units THEN 'Shortfall' ELSE 'Sufficient stock' END AS stock_status, next_due, stock_sku AS sku
FROM variants LEFT JOIN stock USING(sm_store_id,sm_product_variant_key)
ORDER BY CASE WHEN due_units > available_units THEN 0 WHEN available_units IS NULL THEN 1 ELSE 2 END, short_units DESC,next_due,variant_key LIMIT 100
