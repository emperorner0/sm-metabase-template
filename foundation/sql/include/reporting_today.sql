-- Today: the day the Today filter selects (src/filters.mjs). Metabase gives it in its report
-- time zone, as it does the Date filter's relative choices; hosted installs set that zone to the
-- reporting store's. A query that calls CURRENT_DATE is never served from BigQuery's result
-- cache; one that takes the day as a filter value is, until a table it reads changes. The filter
-- is a predicate, so evaluate it on calendar days; a range set by hand keeps its last day. Read
-- it, and what derives from it, through joins: BigQuery cannot de-correlate a subquery over the
-- calendar, so a scalar subquery would evaluate it again for every row.
reporting_today AS (
  SELECT MAX(date) AS date
  FROM (
-- @include calendar_days
  ) today_calendar
  WHERE {{today}}
),
