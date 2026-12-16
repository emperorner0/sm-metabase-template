-- @include ads_selected
-- @include periods
campaigns AS (
SELECT
  periods.position,
  -- @include ad_platform_name
  AS ad_platform,
  ad_account_id,
  ad_campaign_id,
  MAX(ad_campaign_name) AS campaign_name,
  SUM(ad_spend) AS ad_spend,
  SUM(ad_impressions) AS impressions,
  SUM(ad_clicks) AS clicks,
  SAFE_DIVIDE(SUM(ad_clicks), SUM(ad_impressions)) AS click_through_rate,
  SAFE_DIVIDE(SUM(ad_spend), SUM(ad_clicks)) AS cost_per_click,
  SUM(ad_platform_reported_conversions) AS platform_conversions,
  SUM(ad_platform_reported_revenue) AS platform_revenue,
  SAFE_DIVIDE(SUM(ad_platform_reported_revenue), SUM(ad_spend)) AS platform_roas,
  SAFE_DIVIDE(SUM(ad_spend), SUM(ad_platform_reported_conversions)) AS cost_per_platform_conversion,
  -- The Ad platform filter's own value, which a campaign click sets; the table hides it.
  source_system
FROM period_ranges periods
JOIN `DATASET.rpt_ad_performance_daily` ON `DATASET.rpt_ad_performance_daily`.date BETWEEN periods.range_start AND periods.range_end
  AND WITH(source_date AS `DATASET.rpt_ad_performance_daily`.date,
-- @include period_cover
  )
WHERE ad_campaign_id IS NOT NULL
  AND periods.position IN (1,2) [[AND {{ad_platform}}]] [[AND {{store}}]] [[AND {{campaign}}]] [[AND {{campaign_id}}]] [[AND {{ad_set}}]] [[AND {{ad}}]]
GROUP BY source_system, ad_account_id, ad_campaign_id, periods.position
),
reviewed_campaigns AS (
SELECT c.campaign_name, c.ad_spend,
  c.ad_spend - b.ad_spend AS ad_spend_difference, c.platform_roas,
  c.platform_roas - b.platform_roas AS roas_difference, c.platform_conversions,
  CASE
    WHEN b.ad_spend IS NULL THEN 'No comparison'
    WHEN c.ad_spend = b.ad_spend OR c.platform_roas = b.platform_roas THEN 'Spend or ROAS flat'
    WHEN c.ad_spend > b.ad_spend AND c.platform_roas < b.platform_roas THEN 'Spend up, return down'
    WHEN c.ad_spend > b.ad_spend THEN 'Spend up, return up'
    WHEN c.platform_roas > b.platform_roas THEN 'Spend down, return up'
    ELSE 'Spend down, return down' END AS review,
  c.ad_platform, c.platform_revenue, c.impressions, c.clicks, c.click_through_rate, c.cost_per_click,
  c.cost_per_platform_conversion, c.ad_account_id, c.ad_campaign_id, c.source_system
FROM campaigns c LEFT JOIN campaigns b
  ON b.position = 2 AND c.source_system = b.source_system AND c.ad_campaign_id = b.ad_campaign_id
  AND c.ad_account_id IS NOT DISTINCT FROM b.ad_account_id
  -- Match only comparable delivery so the label and both differences agree.
  AND c.ad_spend > 0 AND b.ad_spend > 0
  AND c.platform_roas IS NOT NULL AND b.platform_roas IS NOT NULL
WHERE c.position = 1
)
