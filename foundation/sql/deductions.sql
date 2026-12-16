WITH
-- @include summary_comparison
totals AS (
  SELECT
    periods.position AS period_position,
    SUM(IF(@valid_sales_channel, order_gross_revenue, 0)) AS gross,
    SUM(IF(@valid_sales_channel, order_discounts, 0)) AS discounts,
    SUM(IF(@valid_sales_channel, order_refunds, 0)) AS refunds,
    SUM(IF(@valid_sales_channel, order_net_revenue, 0)) AS net
  FROM summary_comparison periods
  JOIN `DATASET.rpt_executive_summary_daily`
    ON `DATASET.rpt_executive_summary_daily`.date BETWEEN periods.range_start AND periods.range_end
    AND WITH(source_date AS `DATASET.rpt_executive_summary_daily`.date,
-- @include period_cover
    )
  WHERE TRUE [[AND {{channel}}]] [[AND {{store}}]]
  GROUP BY periods.position
),
items AS (
  SELECT totals.period_position, item.*
  FROM totals,
  UNNEST([
    STRUCT(1 AS position, 'Gross revenue' AS measure, gross AS amount),
    STRUCT(2, 'Discounts', discounts),
    STRUCT(3, 'Refunds', refunds),
    STRUCT(4, 'Net revenue', net),
    STRUCT(5, 'Unreconciled difference', net - gross - discounts - refunds)
  ]) item
)
SELECT
  selection.measure,
  selection.amount,
  comparison.amount AS compare_amount,
  selection.amount - comparison.amount AS amount_difference
FROM items selection
LEFT JOIN items comparison ON comparison.period_position = 2 AND comparison.position = selection.position
WHERE selection.period_position = 1
ORDER BY selection.position
