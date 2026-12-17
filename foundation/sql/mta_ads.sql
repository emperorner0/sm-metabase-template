-- Ads matched to an ad ID (ad level), without brand campaigns, which receive no credit.
WITH ads AS (
 SELECT
  -- @include ad_platform_name
  AS platform, ad_id, COALESCE(MAX(ad_name), 'Unnamed ad') AS ad_name, MAX(ad_campaign_name) AS campaign,
  MAX(ad_campaign_tactic) AS tactic, MAX(ad_creative_image_url) AS image_url,
  SUM(ad_spend) AS spend, SUM(sm_first_touch_revenue) AS first_revenue, SUM(sm_linear_revenue) AS linear_revenue,
  SUM(sm_last_touch_revenue) AS last_revenue, SUM(ad_platform_reported_revenue) AS platform_revenue
 FROM `EXPERIMENTAL.rpt_ad_attribution_performance_daily`
 WHERE {{date}} AND waterfall_level = 'ad_level' AND ad_id IS NOT NULL AND LOWER(IFNULL(ad_campaign_tactic, '')) != 'brand'
  [[AND {{store}}]] [[AND {{ad_platform}}]] [[AND {{campaign}}]] [[AND {{ad}}]] [[AND {{ad_id}}]] [[AND {{campaign_tactic}}]]
 GROUP BY 1, 2
)
-- The table has no room for Ad ID, so a name several ads share starts with the end of each one's ID.
SELECT image_url, platform, ad_id,
 IF(COUNT(*) OVER (PARTITION BY ad_name) > 1, CONCAT('#', RIGHT(ad_id, 6), ' · ', ad_name), ad_name) AS ad_name, campaign, tactic, spend, first_revenue, linear_revenue, last_revenue, platform_revenue,
 SAFE_DIVIDE(first_revenue, spend) AS first_roas, SAFE_DIVIDE(linear_revenue, spend) AS linear_roas,
 SAFE_DIVIDE(last_revenue, spend) AS last_roas,
 COUNT(*) OVER () AS ad_count
FROM ads ORDER BY spend DESC, platform, ad_id LIMIT 200
