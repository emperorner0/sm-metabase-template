-- A Metabase date field filter expands to a predicate. Evaluate it on calendar days
-- so empty boundary days cannot shorten the selection. Open-ended and nonconsecutive
-- selections have no comparable preceding period.
bounds AS (
  SELECT NULLIF(MIN(date), DATE '0001-01-01') AS start_date,
    NULLIF(MAX(date), DATE '9999-12-31') AS end_date,
    COUNT(*) < DATE_DIFF(MAX(date), MIN(date), DAY) + 1 AS has_gaps,
    IF(MIN(date) > DATE '0001-01-01' AND MAX(date) < DATE '9999-12-31'
      AND COUNT(*) = DATE_DIFF(MAX(date), MIN(date), DAY) + 1, COUNT(*), NULL) AS days_in_period
  FROM (
-- @include calendar_days
  ) selected_calendar
  WHERE {{date}}
)
