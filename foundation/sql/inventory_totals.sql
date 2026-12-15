SELECT SUM(inventory_quantity_available) AS available_units, COUNTIF(inventory_quantity_available <= 0) AS out_of_stock_positions, COUNT(*) AS eligible_positions,
  MIN(DATE(inventory_snapshot_at, 'REPORTING_TIME_ZONE')) AS oldest_stock_day,
  MAX(DATE(inventory_snapshot_at, 'REPORTING_TIME_ZONE')) AS latest_stock_day,
  COUNTIF(before_sales) AS older_positions, COUNTIF(inventory_snapshot_at IS NULL) AS undated_positions
FROM (
-- @include observed_inventory
)
HAVING COUNT(*) > 0
