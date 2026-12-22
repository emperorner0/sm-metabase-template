-- Online DTC ads outside brand campaigns, which receive no credit, and one row without an ad ID for what names
-- no ad: visits matched only to a campaign, ad group or channel, and spend the platform reports above the ad.
WITH ads AS (
 SELECT
  IF(waterfall_level = 'ad_level' AND ad_id IS NOT NULL,
  -- @include ad_platform_name
  , NULL) AS platform, IF(waterfall_level = 'ad_level', ad_id, NULL) AS ad_id,
  COALESCE(MAX(ad_name), 'Unnamed ad') AS ad_name, MAX(ad_campaign_name) AS campaign,
  MAX(ad_campaign_tactic) AS tactic, MAX(ad_creative_image_url) AS image_url,
  SUM(ad_spend) AS spend, SUM(sm_first_touch_revenue) AS first_revenue, SUM(sm_linear_revenue) AS linear_revenue,
  SUM(sm_last_touch_revenue) AS last_revenue, SUM(ad_platform_reported_revenue) AS platform_revenue
 FROM `EXPERIMENTAL.rpt_ad_attribution_performance_daily`
 WHERE {{date}} AND sm_channel = 'online_dtc' AND LOWER(IFNULL(ad_campaign_tactic, '')) != 'brand'
  [[AND {{store}}]] [[AND {{ad_platform}}]] [[AND {{campaign}}]] [[AND {{ad}}]] [[AND {{ad_id}}]] [[AND {{campaign_tactic}}]]
 GROUP BY 1, 2
)
-- The table has no room for Ad ID, so a name several ads share starts with the end of each one's ID. The row that
-- names no ad has no ROAS: most of the spend behind its credit is on the ads.
SELECT IF(ad_id IS NULL, NULL, image_url) AS image_url, platform, ad_id,
 CASE WHEN ad_id IS NULL THEN 'Not matched to a specific ad'
  WHEN COUNT(*) OVER (PARTITION BY ad_id IS NULL, ad_name) > 1 THEN CONCAT('#', RIGHT(ad_id, 6), ' · ', ad_name)
  ELSE ad_name END AS ad_name,
 IF(ad_id IS NULL, NULL, campaign) AS campaign, IF(ad_id IS NULL, NULL, tactic) AS tactic,
 spend, first_revenue, linear_revenue, last_revenue, platform_revenue,
 IF(ad_id IS NULL, NULL, SAFE_DIVIDE(first_revenue, spend)) AS first_roas,
 IF(ad_id IS NULL, NULL, SAFE_DIVIDE(linear_revenue, spend)) AS linear_roas,
 IF(ad_id IS NULL, NULL, SAFE_DIVIDE(last_revenue, spend)) AS last_roas,
 COUNT(ad_id) OVER () AS ad_count
FROM ads
QUALIFY ad_id IS NULL OR ROW_NUMBER() OVER (PARTITION BY ad_id IS NULL ORDER BY spend DESC, platform, ad_id) <= 200
ORDER BY ad_id IS NOT NULL, spend DESC, platform, ad_id
