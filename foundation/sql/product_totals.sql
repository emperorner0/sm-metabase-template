WITH
-- @include order_lines_selected
totals AS (
  SELECT
    periods.position,
    periods.start_date,
    SUM(order_line_net_revenue) AS net_revenue,
    SUM(order_line_net_quantity) AS units
  FROM product_days periods
  JOIN `DATASET.obt_order_lines`
    ON DATE(`DATASET.obt_order_lines`.order_processed_at_local_datetime) = periods.included_date
    AND WITH(source_date AS DATE(`DATASET.obt_order_lines`.order_processed_at_local_datetime),
-- @include period_cover
    )
  WHERE is_order_sm_valid = TRUE [[AND {{channel}}]] [[AND {{store}}]]
  GROUP BY periods.position, periods.start_date
)
SELECT
  selection.* EXCEPT (position),
  comparison.net_revenue AS compare_net_revenue,
  comparison.units AS compare_units,
  second_comparison.net_revenue AS compare2_net_revenue,
  second_comparison.units AS compare2_units
FROM totals selection
LEFT JOIN totals comparison ON comparison.position = 2
LEFT JOIN totals second_comparison ON second_comparison.position = 3
WHERE selection.position = 1
