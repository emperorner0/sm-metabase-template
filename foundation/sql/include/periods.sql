-- Comparison periods. Position 1 is the selection, 2 is Compare with and 3 is Second
-- comparison. The question defines a CTE named selected, with start_date and end_date, and
-- reporting_today before this; the foundation's questions take both from selected_period: the
-- requested dates, a period in progress ending on the latest published day. Previous period follows what the
-- selection is: one day compares with the same weekday a week earlier; a calendar month,
-- quarter or year, complete or to date (ending within the last two days of today in the
-- reporting time zone), with the one before it; any other range, a calendar week included,
-- with the same number of days just before it. Last year, the Second comparison's
-- default, is the same weekday last year for one day (a calendar date last year usually
-- fell on another weekday, and weekdays sell differently) and the same period last year
-- otherwise, a whole month ending on that month's last day (February 2025 compares with
-- 1-29 February 2024). A second comparison on the same dates is left out. The App Starter's
-- rules are similar but treat calendar weeks as periods.
selection_shape AS (
  SELECT
    start_date,
    end_date,
    DATE_DIFF(end_date, start_date, DAY) + 1 AS days,
    CASE
      WHEN start_date = end_date THEN 'day'
      WHEN start_date = DATE_TRUNC(start_date, MONTH) AND end_date = LAST_DAY(start_date, MONTH) THEN 'month'
      WHEN start_date = DATE_TRUNC(start_date, MONTH) AND DATE_TRUNC(end_date, MONTH) = start_date
        AND end_date >= DATE_SUB(reporting_today.date, INTERVAL 2 DAY) THEN 'month_to_date'
      WHEN start_date = DATE_TRUNC(start_date, QUARTER) AND end_date = LAST_DAY(start_date, QUARTER) THEN 'quarter'
      WHEN start_date = DATE_TRUNC(start_date, QUARTER) AND DATE_TRUNC(end_date, QUARTER) = start_date
        AND end_date >= DATE_SUB(reporting_today.date, INTERVAL 2 DAY) THEN 'quarter_to_date'
      WHEN start_date = DATE_TRUNC(start_date, YEAR) AND end_date = LAST_DAY(start_date, YEAR) THEN 'year'
      WHEN start_date = DATE_TRUNC(start_date, YEAR) AND DATE_TRUNC(end_date, YEAR) = start_date
        AND end_date >= DATE_SUB(reporting_today.date, INTERVAL 2 DAY) THEN 'year_to_date'
      ELSE 'rolling'
    END AS kind
  FROM selected CROSS JOIN reporting_today
  WHERE NOT selected.has_gaps
),
comparison_choices AS (
  SELECT 2 AS position, {{compare}} AS mode
  UNION ALL
  SELECT 3, IF({{compare}} = 'off', 'off', {{compare2}})
),
comparison_candidates AS (
  SELECT
    comparison_choices.position,
    CASE mode
      WHEN 'weekday' THEN IF(kind = 'day', 'Same weekday last year', 'Same weekdays last year')
      WHEN 'last_year' THEN IF(kind = 'day', 'Same weekday last year', 'Same period last year')
      WHEN 'year' THEN IF(kind = 'day', 'Same date last year', 'Same period last year')
      WHEN 'previous' THEN CASE kind
        WHEN 'day' THEN 'Same weekday last week'
        WHEN 'month' THEN 'Previous month'
        WHEN 'month_to_date' THEN 'Previous month to date'
        WHEN 'quarter' THEN 'Previous quarter'
        WHEN 'quarter_to_date' THEN 'Previous quarter to date'
        WHEN 'year' THEN 'Previous year'
        WHEN 'year_to_date' THEN 'Previous year to date'
        ELSE FORMAT('Previous %d days', days)
      END
    END AS label,
    CASE mode
      WHEN 'weekday' THEN DATE_SUB(start_date, INTERVAL 364 DAY)
      WHEN 'last_year' THEN IF(kind = 'day', DATE_SUB(start_date, INTERVAL 364 DAY), DATE_SUB(start_date, INTERVAL 1 YEAR))
      WHEN 'year' THEN IF(kind = 'day' AND FORMAT_DATE('%m-%d', start_date) = '02-29', NULL, DATE_SUB(start_date, INTERVAL 1 YEAR))
      WHEN 'previous' THEN CASE kind
        WHEN 'day' THEN DATE_SUB(start_date, INTERVAL 7 DAY)
        WHEN 'month' THEN DATE_SUB(start_date, INTERVAL 1 MONTH)
        WHEN 'month_to_date' THEN DATE_SUB(start_date, INTERVAL 1 MONTH)
        WHEN 'quarter' THEN DATE_SUB(start_date, INTERVAL 1 QUARTER)
        WHEN 'quarter_to_date' THEN DATE_SUB(start_date, INTERVAL 1 QUARTER)
        WHEN 'year' THEN DATE_SUB(start_date, INTERVAL 1 YEAR)
        WHEN 'year_to_date' THEN DATE_SUB(start_date, INTERVAL 1 YEAR)
        ELSE DATE_SUB(start_date, INTERVAL days DAY)
      END
    END AS start_date,
    CASE mode
      WHEN 'weekday' THEN DATE_SUB(end_date, INTERVAL 364 DAY)
      WHEN 'last_year' THEN CASE kind WHEN 'day' THEN DATE_SUB(end_date, INTERVAL 364 DAY)
        WHEN 'month' THEN LAST_DAY(DATE_SUB(start_date, INTERVAL 1 YEAR), MONTH) ELSE DATE_SUB(end_date, INTERVAL 1 YEAR) END
      WHEN 'year' THEN CASE WHEN kind = 'day' AND FORMAT_DATE('%m-%d', start_date) = '02-29' THEN NULL
        WHEN kind = 'month' THEN LAST_DAY(DATE_SUB(start_date, INTERVAL 1 YEAR), MONTH) ELSE DATE_SUB(end_date, INTERVAL 1 YEAR) END
      WHEN 'previous' THEN CASE kind
        WHEN 'day' THEN DATE_SUB(end_date, INTERVAL 7 DAY)
        WHEN 'month' THEN LAST_DAY(DATE_SUB(start_date, INTERVAL 1 MONTH), MONTH)
        -- A shorter previous month compares through its last day.
        WHEN 'month_to_date' THEN DATE_SUB(end_date, INTERVAL 1 MONTH)
        WHEN 'quarter' THEN LAST_DAY(DATE_SUB(start_date, INTERVAL 1 QUARTER), QUARTER)
        -- No previous quarter to date when the previous quarter is shorter than the selection.
        WHEN 'quarter_to_date' THEN IF(
          DATE_ADD(DATE_SUB(start_date, INTERVAL 1 QUARTER), INTERVAL days - 1 DAY) > LAST_DAY(DATE_SUB(start_date, INTERVAL 1 QUARTER), QUARTER),
          NULL, DATE_ADD(DATE_SUB(start_date, INTERVAL 1 QUARTER), INTERVAL days - 1 DAY))
        WHEN 'year' THEN DATE_SUB(end_date, INTERVAL 1 YEAR)
        WHEN 'year_to_date' THEN DATE_SUB(end_date, INTERVAL 1 YEAR)
        ELSE DATE_SUB(start_date, INTERVAL 1 DAY)
      END
    END AS end_date
  FROM comparison_choices
  CROSS JOIN selection_shape
),
periods AS (
  SELECT 1 AS position, 'Selected period' AS label, start_date, end_date, has_gaps FROM selected
  UNION ALL
  SELECT candidate.position, candidate.label, candidate.start_date, candidate.end_date, FALSE AS has_gaps
  FROM comparison_candidates candidate
  LEFT JOIN comparison_candidates first_comparison
    ON candidate.position = 3 AND first_comparison.position = 2
      AND first_comparison.start_date = candidate.start_date
      AND first_comparison.end_date = candidate.end_date
  WHERE candidate.start_date IS NOT NULL AND candidate.end_date IS NOT NULL
    AND first_comparison.position IS NULL
),
-- Keep ordinary selections and comparison periods as single range joins. Split only
-- disjoint selections into their requested days, one year at a time to bound each array.
period_ranges AS (
  SELECT position, start_date, end_date, COALESCE(date, start_date) AS range_start,
    COALESCE(date, end_date) AS range_end
  FROM (
    SELECT periods.*, date FROM periods
    LEFT JOIN UNNEST(GENERATE_ARRAY(IF(has_gaps, EXTRACT(YEAR FROM start_date), NULL), EXTRACT(YEAR FROM end_date))) year ON TRUE
    LEFT JOIN UNNEST(GENERATE_DATE_ARRAY(GREATEST(start_date, DATE(year, 1, 1)), LEAST(end_date, DATE(year, 12, 31)))) date ON TRUE
  ) selected_calendar
  WHERE {{date}} OR date IS NULL
),
