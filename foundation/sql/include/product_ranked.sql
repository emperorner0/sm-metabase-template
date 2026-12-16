-- Products or variants (Group by) of valid order lines in the selection and Compare with,
-- with the Rank by value of each. Share of total is against every product, whatever a
-- question then keeps, so shares sum to 100%: a product with a negative value has a negative
-- share, and no total above zero means no shares. The question supplies WITH before this and selects from shared.
-- @include order_lines_selected
lines AS (
  SELECT
    periods.position,
    CONCAT(IFNULL(source_system, '(none)'), ' / ', IFNULL(product_id, '(none)'),
      IF({{product_group}} = 'variant', CONCAT(' / ', IFNULL(product_variant_id, '(none)')), '')) AS product_key,
    -- What a search can name exactly: the product and variant IDs, and every SKU sold.
    ANY_VALUE(product_id) AS product_id,
    IF({{product_group}} = 'variant', ANY_VALUE(product_variant_id), NULL) AS variant_id,
    ARRAY_AGG(DISTINCT LOWER(sku) IGNORE NULLS) AS skus,
    ARRAY_AGG(product_title IGNORE NULLS ORDER BY order_processed_at_local_datetime DESC LIMIT 1)[SAFE_OFFSET(0)] AS product_title,
    IF({{product_group}} = 'variant',
      ARRAY_AGG(product_variant_title IGNORE NULLS ORDER BY order_processed_at_local_datetime DESC LIMIT 1)[SAFE_OFFSET(0)], NULL) AS variant_title,
    ARRAY_AGG(primary_product_image_url IGNORE NULLS ORDER BY order_processed_at_local_datetime DESC LIMIT 1)[SAFE_OFFSET(0)] AS image_url,
    SUM(order_line_net_revenue) AS net_revenue,
    SUM(order_line_net_quantity) AS units,
    SUM(order_line_product_gross_profit) AS product_gross_profit,
    -SUM(order_line_refunds) AS refund_amount,
    -SUM(order_line_refund_quantity) AS refunded_units,
    SUM(order_line_quantity) AS ordered_units,
    COUNTIF(order_line_id IS NOT NULL AND order_line_product_cost IS NULL) AS missing_cost_lines,
    COUNTIF(order_line_id IS NOT NULL AND order_line_product_cost = 0) AS zero_cost_lines
  FROM product_days periods
  JOIN `DATASET.obt_order_lines`
    ON DATE(`DATASET.obt_order_lines`.order_processed_at_local_datetime) = periods.included_date
    AND WITH(source_date AS DATE(`DATASET.obt_order_lines`.order_processed_at_local_datetime),
-- @include period_cover
    )
  WHERE periods.position IN (1, 2) AND is_order_sm_valid = TRUE [[AND {{channel}}]] [[AND {{store}}]]
  GROUP BY periods.position, product_key
),
ranked AS (
  SELECT
    COALESCE(selection.image_url, comparison.image_url) AS image_url,
    COALESCE(selection.product_title, comparison.product_title) AS product_title,
    COALESCE(selection.variant_title, comparison.variant_title) AS variant_title,
    CASE WHEN selection.product_key IS NULL THEN 'Comparison only'
      WHEN comparison.product_key IS NOT NULL THEN 'Both periods'
      WHEN flags.can_compare THEN 'Selected period only'
      ELSE 'Selected period' END AS period_presence,
    CASE {{product_rank}}
      WHEN 'units' THEN selection.units
      WHEN 'gross_profit' THEN selection.product_gross_profit
      WHEN 'refunds' THEN selection.refund_amount
      WHEN 'refunded_units' THEN selection.refunded_units
      ELSE selection.net_revenue
    END AS value,
    CASE {{product_rank}}
      WHEN 'units' THEN comparison.units
      WHEN 'gross_profit' THEN comparison.product_gross_profit
      WHEN 'refunds' THEN comparison.refund_amount
      WHEN 'refunded_units' THEN comparison.refunded_units
      ELSE comparison.net_revenue
    END AS compare_value,
    SAFE_DIVIDE(selection.refunded_units, selection.ordered_units) AS refund_rate,
    selection.missing_cost_lines,
    selection.zero_cost_lines,
    COALESCE(selection.product_key, comparison.product_key) AS product_key,
    COALESCE(selection.product_id, comparison.product_id) AS product_id,
    COALESCE(selection.variant_id, comparison.variant_id) AS variant_id,
    ARRAY_CONCAT(IFNULL(selection.skus, []), IFNULL(comparison.skus, [])) AS skus
  FROM (SELECT * FROM lines WHERE position = 1) selection
  FULL JOIN (SELECT * FROM lines WHERE position = 2) comparison USING (product_key)
  CROSS JOIN (SELECT COUNTIF(position = 2) > 0 AS can_compare FROM periods) flags
),
shared AS (
  SELECT *, value - compare_value AS value_difference,
    IF(COUNT(*) OVER (PARTITION BY product_title, variant_title) > 1,
      CONCAT(COALESCE(product_title, 'Untitled'), ' · ', product_key), COALESCE(product_title, product_key)) AS product_label,
    IF(SUM(value) OVER () > 0, SAFE_DIVIDE(value, SUM(value) OVER ()), NULL) AS share_of_total
  FROM ranked
)
