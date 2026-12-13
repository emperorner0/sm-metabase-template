-- @include online_journeys
SELECT opener, closer, COUNT(*) AS orders, COUNTIF(channel_count>1) AS multiple_channels,
 COUNTIF(lag_days=0) AS same_day, COUNTIF(lag_days>7) AS after_week, COUNT(lag_days) AS measured
FROM selected WHERE coverage='Comparable' [[AND (opener={{journey_channel}} OR closer={{journey_channel}})]]
GROUP BY 1,2 ORDER BY orders DESC,opener,closer LIMIT 100
