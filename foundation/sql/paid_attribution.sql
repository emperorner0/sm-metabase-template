WITH placements AS (
SELECT source_system AS platform, ad_campaign_name AS campaign, ad_name AS creative,
 CASE WHEN sm_channel IS NULL OR sm_channel!='online_dtc' THEN 'Outside Online DTC'
      WHEN LOWER(ad_campaign_tactic)='brand' THEN 'Brand'
      WHEN waterfall_level='channel_level' THEN 'Channel only'
      WHEN waterfall_level='campaign_level' THEN 'Campaign'
      WHEN waterfall_level='ad_group_level' THEN 'Ad group'
      WHEN waterfall_level='ad_level' THEN 'Ad'
      ELSE 'Unknown level' END AS credit_scope, ad_campaign_id, ad_group_id, ad_id,
 SUM(ad_spend) AS spend, SUM(ad_platform_reported_conversions) AS platform_conversions,
 SUM(sm_first_touch_conversions) AS first_credit, SUM(sm_linear_conversions) AS linear_credit,
 SUM(sm_last_touch_conversions) AS last_credit,
 -- Window totals include all matching placement groups before the top-100 cutoff.
 COUNT(*) OVER () AS placement_count,
 SUM(SUM(ad_spend)) OVER () AS total_spend,
 SUM(SUM(sm_last_touch_conversions)) OVER () AS total_last
FROM `EXPERIMENTAL.rpt_ad_attribution_performance_daily` WHERE {{date}} [[AND {{store}}]] [[AND {{ad_platform}}]] [[AND {{campaign}}]] [[AND {{campaign_id}}]] [[AND {{ad_set}}]] [[AND {{ad}}]]
GROUP BY 1,2,3,4,ad_campaign_id,ad_group_id,ad_id
ORDER BY spend DESC, platform, campaign, creative, ad_campaign_id, ad_group_id, ad_id, credit_scope
LIMIT 100
)
SELECT platform, campaign,
 IF(COUNT(*) OVER (PARTITION BY platform,campaign,creative,credit_scope)>1,
    CONCAT(COALESCE(creative,'Unnamed'), ' · ', COALESCE(ad_campaign_id,'–'), '/',
           COALESCE(ad_group_id,'–'), '/', COALESCE(ad_id,'–')), creative) AS creative,
 credit_scope, spend, platform_conversions, first_credit, linear_credit, last_credit,
 placement_count, SAFE_DIVIDE(SUM(spend) OVER (), total_spend) AS listed_spend_share,
 SAFE_DIVIDE(SUM(last_credit) OVER (), total_last) AS listed_last_share
FROM placements
ORDER BY spend DESC, platform, campaign, placements.creative, ad_campaign_id, ad_group_id, ad_id, credit_scope
