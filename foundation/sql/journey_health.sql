-- @include online_journeys
SELECT coverage, COUNT(*) AS orders,
 SAFE_DIVIDE(COUNT(*),SUM(COUNT(*)) OVER ()) AS share_of_total,
 COUNTIF(coverage='Comparable' AND opener!=closer) AS switched,
 COUNTIF(coverage='Comparable' AND opener=closer AND channel_count>1) AS returned
FROM selected GROUP BY 1 ORDER BY orders DESC,coverage
