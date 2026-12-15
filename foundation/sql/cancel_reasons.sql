WITH grouped AS (
 SELECT COALESCE(NULLIF(TRIM(cancellation_reason), ''), 'Reason unknown') AS reason, COALESCE(product_title,'Unknown') AS product,
  -- Subscriptions carry no variant title, so the variant reads as its SKU, then its ID.
  COALESCE(NULLIF(TRIM(sku), ''), CAST(variant_id AS STRING), 'Unknown') AS variant,
  COALESCE(CONCAT(CAST(order_interval_frequency AS STRING), ' ',order_interval_unit),'Unknown') AS cadence, COUNT(*) AS ended
 FROM `DATASET.obt_subscriptions`
 WHERE TRUE [[AND {{store}}]] AND {{date}} AND subscription_cancelled_date IS NOT NULL GROUP BY reason,product,variant,cadence
), ranked AS (
 -- Above 100 combinations, the 99 largest keep a place and the rest have none.
 SELECT *, IF(COUNT(*) OVER () <= 100 OR ROW_NUMBER() OVER combination < 100, ROW_NUMBER() OVER combination, NULL) AS seq
 FROM grouped
 WINDOW combination AS (ORDER BY ended DESC, reason, product, variant, cadence)
)
-- The rest combine in All other, listed last, so the list still adds up to every subscription
-- that ended.
SELECT IF(seq IS NULL, 'All other', reason) AS reason, IF(seq IS NULL, NULL, product) AS product,
 IF(seq IS NULL, NULL, variant) AS variant, IF(seq IS NULL, NULL, cadence) AS cadence, SUM(ended) AS ended
FROM ranked
GROUP BY 1, 2, 3, 4
ORDER BY MIN(seq) IS NULL, MIN(seq)
