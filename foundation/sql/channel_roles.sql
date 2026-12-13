-- @include online_journeys
SELECT channel, SUM(first_weight) AS first_credit, SUM(linear_weight) AS linear_credit, SUM(last_weight) AS last_credit,
 SUM(last_weight)-SUM(first_weight) AS credit_change, COUNTIF(linear_weight>0 AND channel!=opener AND channel!=closer) AS assists
FROM selected JOIN by_channel USING(sm_store_id,sm_order_key)
WHERE coverage='Comparable' AND (first_weight>0 OR linear_weight>0 OR last_weight>0)
GROUP BY 1 ORDER BY first_credit+last_credit DESC,channel
