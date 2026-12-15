SELECT *, DATE(inventory_snapshot_at, 'REPORTING_TIME_ZONE') <
  DATE_SUB(CURRENT_DATE('REPORTING_TIME_ZONE'), INTERVAL 28 DAY) AS before_sales
FROM (
-- @include eligible_inventory
)
