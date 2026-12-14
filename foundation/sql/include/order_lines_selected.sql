-- The selected period of a question on order lines, by processed date (selected_period).
published AS (
  SELECT MIN(date) AS first_date, MAX(date) AS last_date
  FROM (SELECT DATE(order_processed_at_local_datetime) AS date FROM `DATASET.obt_order_lines` WHERE TRUE [[AND {{store}}]]) selected_calendar
  WHERE {{date}}
),
-- @include selected_period
-- @include periods
-- Expand the small calendar side of the join so BigQuery can match order lines by
-- day instead of comparing every row to each range. Bound each array to one year.
product_days AS (
  SELECT position, start_date, included_date
  FROM period_ranges
  CROSS JOIN UNNEST(GENERATE_ARRAY(EXTRACT(YEAR FROM range_start), EXTRACT(YEAR FROM range_end))) year
  CROSS JOIN UNNEST(GENERATE_DATE_ARRAY(GREATEST(range_start, DATE(year, 1, 1)), LEAST(range_end, DATE(year, 12, 31)))) included_date
),
