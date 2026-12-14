  image_url,
  product_label AS product_title,
  variant_title,
  period_presence,
  CASE {{product_rank}}
    WHEN 'units' THEN 'Net units'
    WHEN 'gross_profit' THEN 'Product gross profit'
    WHEN 'refunds' THEN 'Refund amount'
    WHEN 'refunded_units' THEN 'Refunded units'
    ELSE 'Net revenue' END AS ranked_measure,
  IF({{product_rank}} IN ('units', 'refunded_units'), CAST(value AS STRING), /* @money */ FORMAT("%'.2f", value)) AS selected_display,
  IF({{product_rank}} IN ('units', 'refunded_units'), CAST(compare_value AS STRING), /* @money */ FORMAT("%'.2f", compare_value)) AS prior_display,
  IF({{product_rank}} IN ('units', 'refunded_units'), CAST(value_difference AS STRING), /* @money */ FORMAT("%'.2f", value_difference)) AS change_display,
  value,
  share_of_total,
  compare_value,
  value_difference,
  IF(compare_value > 0, SAFE_DIVIDE(value_difference, compare_value), NULL) AS value_change,
  refund_rate,
  missing_cost_lines,
  zero_cost_lines
