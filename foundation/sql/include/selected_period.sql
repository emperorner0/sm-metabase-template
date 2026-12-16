-- The selected period: the days the Date filter requests. One still in progress (ending
-- within the last two days of today in the reporting time zone, the cutoff periods counts a
-- period to date by, or open-ended) ends on the latest of them the source has published for
-- the selected stores, and no later than yesterday, so it compares whole days to date; only
-- a period starting today shows today so far. A closed period keeps its requested end, so
-- missing days stay visible. An open start takes the first published day. The question's other filters
-- (channel, platform, campaign, product) never move it: a sparse filter is a quiet period,
-- not a shorter one. The question defines published, with first_date and last_date of its
-- source's days in the Date filter for the selected stores only, before this (each source
-- has an include that does). With no published day there is no period. Read selected and
-- what derives from it through joins: BigQuery cannot de-correlate a subquery over the
-- calendar.
-- @include reporting_today
-- @include calendar_bounds
, selected AS (
  SELECT IF(published.last_date IS NULL, NULL, COALESCE(bounds.start_date, published.first_date)) AS start_date,
    bounds.has_gaps,
    CASE
      WHEN published.last_date IS NULL THEN NULL
      WHEN bounds.end_date < DATE_SUB(reporting_today.date, INTERVAL 2 DAY) THEN bounds.end_date
      WHEN bounds.start_date >= reporting_today.date THEN published.last_date
      ELSE LEAST(published.last_date, DATE_SUB(reporting_today.date, INTERVAL 1 DAY))
    END AS end_date
  FROM bounds CROSS JOIN published CROSS JOIN reporting_today
),
