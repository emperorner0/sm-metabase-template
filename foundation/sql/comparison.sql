-- @include comparison_rows
SELECT period, start_date, end_date, period_net_revenue, net_revenue_difference,
  volume_effect, net_revenue_difference - volume_effect AS value_effect,
  * EXCEPT (position, comparable, period, start_date, end_date, period_net_revenue, net_revenue_difference, volume_effect)
FROM (
  SELECT *,
    IF(comparable, MAX(IF(position = 1, period_net_revenue, NULL)) OVER () - period_net_revenue, NULL) AS net_revenue_difference,
    IF(comparable AND MAX(IF(position = 1, period_summary_orders, NULL)) OVER () > 0 AND period_summary_orders > 0,
      (MAX(IF(position = 1, period_summary_orders, NULL)) OVER () - period_summary_orders)
        * SAFE_DIVIDE(period_net_revenue, period_summary_orders), NULL) AS volume_effect
  FROM comparison_rows
)
ORDER BY position
