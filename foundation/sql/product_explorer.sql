WITH
-- @include product_ranked
SELECT
-- @include product_columns
FROM shared
-- Find a product keeps the rows whose product or variant title contains the text, or whose
-- product ID, variant ID or a SKU sold is exactly it, before the limit.
[[WHERE STRPOS(LOWER(IFNULL(product_title, '')), LOWER(TRIM({{product_search}}))) > 0
  OR STRPOS(LOWER(IFNULL(variant_title, '')), LOWER(TRIM({{product_search}}))) > 0
  OR LOWER(TRIM({{product_search}})) IN (LOWER(IFNULL(product_id, '')), LOWER(IFNULL(variant_id, '')))
  OR LOWER(TRIM({{product_search}})) IN UNNEST(skus)]]
ORDER BY value DESC, product_key
LIMIT 200
