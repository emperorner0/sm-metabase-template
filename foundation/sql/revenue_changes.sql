WITH
-- @include summary_comparison
-- Every day the selected stores published in either period. A published day with no sales in
-- the selected channel compares as zero; only a day with no published rows is left out.
published_days AS (
  SELECT DISTINCT periods.position, periods.start_date, `DATASET.rpt_executive_summary_daily`.date
  FROM summary_comparison periods
  JOIN `DATASET.rpt_executive_summary_daily`
    ON `DATASET.rpt_executive_summary_daily`.date BETWEEN periods.range_start AND periods.range_end
    AND WITH(source_date AS `DATASET.rpt_executive_summary_daily`.date,
-- @include period_cover
    )
  WHERE TRUE [[AND {{store}}]]
),
daily AS (
  SELECT
    days.position,
    DATE_DIFF(days.date, days.start_date, DAY) AS day_index,
    days.date,
    SUM(IF(@valid_sales_channel, order_net_revenue, 0)) AS net_revenue
  FROM published_days days
  LEFT JOIN (
    SELECT * FROM `DATASET.rpt_executive_summary_daily` WHERE TRUE [[AND {{channel}}]] [[AND {{store}}]]
      AND WITH(source_date AS date,
-- @include period_cover
      )
  ) selected_calendar ON selected_calendar.date = days.date
  GROUP BY days.position, day_index, days.date
)
SELECT
  selection.date,
  comparison.date AS comparison_date,
  selection.net_revenue,
  comparison.net_revenue AS compare_net_revenue,
  selection.net_revenue - comparison.net_revenue AS net_revenue_difference,
-- @include net_revenue_change
  AS net_revenue_change
FROM daily selection
JOIN daily comparison ON comparison.position = 2 AND comparison.day_index = selection.day_index
-- A day that did not change is not a change.
WHERE selection.position = 1 AND selection.net_revenue != comparison.net_revenue
ORDER BY ABS(selection.net_revenue - comparison.net_revenue) DESC, selection.date
LIMIT 3
