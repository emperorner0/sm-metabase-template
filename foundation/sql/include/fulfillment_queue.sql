WITH open_orders AS (
  SELECT sm_store_id, order_id, order_name, order_product_titles_csv, fulfillable_quantity, order_created_at, order_admin_url,
    IF(order_fulfillment_status = 'partial', 'Partially fulfilled', 'Unfulfilled') AS fulfillment_status,
    IF(order_created_at <= CURRENT_TIMESTAMP(), TIMESTAMP_DIFF(CURRENT_TIMESTAMP(), order_created_at, HOUR), NULL) AS age_hours
  FROM `DATASET.rpt_shopify_order_fulfillment`
  WHERE
-- @include open_order
    [[AND {{store}}]]
), queue AS (
  SELECT *,
-- @include age_band
    AS age_band
  FROM open_orders
)
SELECT sm_store_id AS store_id,
  COALESCE(NULLIF(order_name, ''), order_id) AS order_name,
  order_product_titles_csv AS products, fulfillment_status,
  fulfillable_quantity AS remaining_units, age_hours,
  -- Only a web address opens as a link.
  IF(STARTS_WITH(order_admin_url, 'https://'), order_admin_url, NULL) AS shopify_admin_url
FROM queue
-- The filters narrow every outstanding order before the 100 oldest are kept, so an order
-- beyond them can be found. Find an order matches as the Orders tab's search does.
WHERE TRUE
  [[AND fulfillment_status = {{fulfillment_status}}]]
  [[AND age_band = {{waiting}}]]
  [[AND (STARTS_WITH(LOWER(order_name), LOWER(TRIM({{fulfillment_search}})))
    OR STARTS_WITH(LOWER(order_name), CONCAT('#', LOWER(TRIM({{fulfillment_search}}))))
    OR order_id = TRIM({{fulfillment_search}}))]]
ORDER BY order_created_at ASC NULLS LAST, sm_store_id, order_id
LIMIT 100
