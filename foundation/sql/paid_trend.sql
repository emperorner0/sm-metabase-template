WITH
-- @include ads_selected
measures AS (
  SELECT
    CASE {{grain}} WHEN 'week' THEN DATE_TRUNC(date, WEEK(MONDAY)) WHEN 'month' THEN DATE_TRUNC(date, MONTH) ELSE date END AS period_start,
    -- The selected period, so an edge period is partial by the dates, not by which days have rows.
    ANY_VALUE(selected.start_date) AS first_date,
    ANY_VALUE(selected.end_date) AS last_date,
    -- @include ad_platform_name
    AS ad_platform,
    SUM(ad_spend) AS ad_spend,
    SUM(ad_impressions) AS impressions,
    SUM(ad_clicks) AS clicks,
    SUM(ad_platform_reported_conversions) AS platform_conversions,
    SUM(ad_platform_reported_revenue) AS platform_revenue
  -- The Date filter stays a constant predicate on the rows, so BigQuery prunes partitions.
  FROM (SELECT * FROM `DATASET.rpt_ad_performance_daily`
    WHERE TRUE [[AND {{ad_platform}}]] [[AND {{store}}]] [[AND {{campaign}}]] [[AND {{campaign_id}}]] [[AND {{ad_set}}]] [[AND {{ad}}]]) selected_calendar
  CROSS JOIN selected
  WHERE {{date}} AND selected_calendar.date BETWEEN selected.start_date AND selected.end_date
  GROUP BY period_start, ad_platform
),
ranked AS (
  SELECT ad_platform, RANK() OVER (ORDER BY SUM(impressions) DESC, ad_platform) AS platform_rank
  FROM measures
  GROUP BY ad_platform
),
lines AS (
  SELECT
    measures.period_start,
    ANY_VALUE(measures.first_date) AS first_date,
    ANY_VALUE(measures.last_date) AS last_date,
    IF(ranked.platform_rank <= 7, measures.ad_platform, 'Other') AS line,
    SUM(measures.ad_spend) AS spend,
    SUM(measures.impressions) AS shown,
    SUM(measures.clicks) AS clicked,
    SUM(measures.platform_conversions) AS converted,
    SUM(measures.platform_revenue) AS earned
  FROM measures
  JOIN ranked USING (ad_platform)
  GROUP BY measures.period_start, line
)
SELECT
-- @include period_label
  line AS ad_platform,
  CASE {{paid_metric}}
    WHEN 'impressions' THEN shown
    WHEN 'clicks' THEN clicked
    WHEN 'conversions' THEN converted
    WHEN 'revenue' THEN earned
    WHEN 'roas' THEN SAFE_DIVIDE(earned, spend)
    WHEN 'cost_per_conversion' THEN SAFE_DIVIDE(spend, converted)
    ELSE spend
  END AS value
FROM lines measures
ORDER BY measures.period_start, ad_platform
