WITH
-- @include reviewed_campaigns
SELECT review, SUM(ad_spend) AS movement_spend, COUNT(*) AS campaign_count
FROM reviewed_campaigns
GROUP BY review
ORDER BY movement_spend DESC, review
