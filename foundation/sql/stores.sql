WITH
-- @include summary_selected
-- @include periods
-- @include store_starts
totals AS (
  SELECT
    `DATASET.rpt_executive_summary_daily`.sm_store_id AS store_id,
    periods.position, periods.start_date,
    SUM(IF(@valid_sales_channel, order_net_revenue, 0)) AS net_revenue,
    SUM(IF(@valid_sales_channel, order_count, 0)) AS summary_orders,
    SAFE_DIVIDE(SUM(IF(@valid_sales_channel, order_net_revenue, 0)), SUM(IF(@valid_sales_channel, order_count, 0))) AS net_revenue_per_summary_order,
    SUM(ad_spend) AS ad_spend,
    SAFE_DIVIDE(SUM(IF(@valid_sales_channel, order_net_revenue, 0)), SUM(ad_spend)) AS mer,
    MAX(`DATASET.rpt_executive_summary_daily`.date) AS latest_date
  FROM period_ranges periods
  JOIN `DATASET.rpt_executive_summary_daily`
    ON `DATASET.rpt_executive_summary_daily`.date BETWEEN periods.range_start AND periods.range_end
    AND WITH(source_date AS `DATASET.rpt_executive_summary_daily`.date,
-- @include period_cover
    )
  WHERE periods.position IN (1, 2) [[AND {{channel}}]]
  GROUP BY store_id, periods.position, periods.start_date
)
SELECT
  COALESCE(selection.store_id,stores.sm_store_id) AS store_id,
  stores.store_name,
  stores.brand_name,
  stores.logo_url,
  stores.store_currency,
  selection.net_revenue,
-- @include net_revenue_change
  AS net_revenue_change,
  selection.summary_orders,
  selection.net_revenue_per_summary_order,
  selection.ad_spend,
  selection.mer,
  selection.latest_date
FROM (SELECT * FROM totals WHERE position=1) selection CROSS JOIN selected dates
LEFT JOIN store_starts starts ON starts.sm_store_id = selection.store_id
LEFT JOIN totals comparison ON comparison.store_id = selection.store_id AND comparison.position = 2
  AND starts.first_date <= comparison.start_date
FULL JOIN (
  SELECT sm_store_id, ANY_VALUE(store_name) AS store_name, ANY_VALUE(brand_name) AS brand_name,
    ANY_VALUE(store_logo_url) AS logo_url, ANY_VALUE(store_currency_code) AS store_currency
  FROM `DATASET.dim_stores`
  GROUP BY sm_store_id
) stores ON stores.sm_store_id = selection.store_id
ORDER BY IF(selection.latest_date IS NULL, 0, IF(selection.latest_date < dates.end_date,1,2)),
  stores.store_currency, net_revenue_change ASC NULLS LAST, store_id
