WITH delivery AS (
  SELECT
-- @include ad_platform_name
    AS platform_key, ad_creative_id, ad_spend
  FROM `DATASET.rpt_ad_performance_daily`
  WHERE {{date}} [[AND {{store}}]] [[AND {{ad_platform}}]] [[AND {{campaign}}]] [[AND {{campaign_id}}]] [[AND {{ad_set}}]] [[AND {{ad}}]]
)
SELECT IF(GROUPING(platform_key) = 1, 'All platforms', platform_key) AS ad_platform,
  -- A credit can put net linked spend outside the total. Keep the amounts, omit the share.
  IF(SUM(IF(ad_creative_id IS NOT NULL, ad_spend, 0)) BETWEEN 0 AND SUM(ad_spend),
    SAFE_DIVIDE(SUM(IF(ad_creative_id IS NOT NULL, ad_spend, 0)), SUM(ad_spend)), NULL) AS linked_share,
  SUM(IF(ad_creative_id IS NULL, ad_spend, 0)) AS unlinked_spend,
  SUM(ad_spend) AS ad_spend
FROM delivery GROUP BY ROLLUP(platform_key)
HAVING COUNT(*) > 0
ORDER BY GROUPING(platform_key) DESC, unlinked_spend DESC, ad_platform
