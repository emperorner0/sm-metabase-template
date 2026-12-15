-- Measures common to the executive cards and comparison tables, grouped once per period.
    SUM(IF(@valid_sales_channel, order_net_revenue, 0)) AS net_revenue,
    SUM(IF(@valid_sales_channel, order_count, 0)) AS summary_orders,
    SUM(ad_spend) AS ad_spend,
    SAFE_DIVIDE(SUM(IF(@valid_sales_channel, order_net_revenue, 0)), SUM(ad_spend)) AS mer
  FROM period_ranges periods
  JOIN `DATASET.rpt_executive_summary_daily`
    ON `DATASET.rpt_executive_summary_daily`.date BETWEEN periods.range_start AND periods.range_end
  WHERE TRUE [[AND {{channel}}]] [[AND {{store}}]]
  GROUP BY periods.position, periods.start_date
