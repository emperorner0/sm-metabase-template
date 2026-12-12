WITH
-- @include reviewed_campaigns
SELECT * FROM reviewed_campaigns
ORDER BY IF(review = 'Spend up, return down', 0, 1),
  ad_spend DESC, ad_platform, ad_account_id, ad_campaign_id
LIMIT 200
