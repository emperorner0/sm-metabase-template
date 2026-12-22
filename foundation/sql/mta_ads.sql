-- Online DTC ads outside brand campaigns, which receive no credit, and one row without an ad ID for what names
-- no ad: visits matched only to a campaign or ad group, and spend the platform reports above the ad.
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
), ranked AS (
 -- Row 0 names no ad, rows 1 to 200 are the ads with the most spend, and row 201 is every other ad, so the rows
 -- add up to all the spend and credit.
 SELECT *, COUNT(ad_id) OVER () AS ad_count, COUNT(*) OVER (PARTITION BY ad_id IS NULL, ad_name) > 1 AS shares_name,
  IF(ad_id IS NULL, 0, LEAST(ROW_NUMBER() OVER (PARTITION BY ad_id IS NULL ORDER BY spend DESC, platform, ad_id), 201)) AS ad_row
 FROM ads
)
-- The table has no room for Ad ID, so a name several ads share starts with the end of each one's ID. The row that
-- names no ad has no ROAS: most of the spend behind its credit is on the ads.
SELECT IF(ad_row BETWEEN 1 AND 200, MAX(image_url), NULL) AS image_url, IF(ad_row BETWEEN 1 AND 200, MAX(platform), NULL) AS platform,
 IF(ad_row BETWEEN 1 AND 200, MAX(ad_id), NULL) AS ad_id,
 CASE ad_row WHEN 0 THEN 'Not matched to a specific ad' WHEN 201 THEN 'All other ads'
  ELSE MAX(IF(shares_name, CONCAT('#', RIGHT(ad_id, 6), ' · ', ad_name), ad_name)) END AS ad_name,
 IF(ad_row BETWEEN 1 AND 200, MAX(campaign), NULL) AS campaign, IF(ad_row BETWEEN 1 AND 200, MAX(tactic), NULL) AS tactic,
 SUM(spend) AS spend, SUM(first_revenue) AS first_revenue, SUM(linear_revenue) AS linear_revenue, SUM(last_revenue) AS last_revenue,
 SUM(platform_revenue) AS platform_revenue,
 IF(ad_row = 0, NULL, SAFE_DIVIDE(SUM(first_revenue), SUM(spend))) AS first_roas,
 IF(ad_row = 0, NULL, SAFE_DIVIDE(SUM(linear_revenue), SUM(spend))) AS linear_roas,
 IF(ad_row = 0, NULL, SAFE_DIVIDE(SUM(last_revenue), SUM(spend))) AS last_roas,
 MAX(ad_count) AS ad_count
FROM ranked GROUP BY ad_row ORDER BY ad_row
