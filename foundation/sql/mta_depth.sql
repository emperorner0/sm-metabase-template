-- @include mta_journeys
-- One distinct value does not mean one answer: last touch also credits visits the count and the other two models
-- leave out, such as brand search for an ad.
SELECT IF(distinct_values >= 10, '10 or more', CAST(distinct_values AS STRING)) AS distinct_values,
 COUNT(*) AS purchases, SAFE_DIVIDE(COUNT(*), SUM(COUNT(*)) OVER ()) AS purchase_share, SUM(purchase_revenue) AS revenue,
 COUNTIF(distinct_values > 1 OR first_value IS DISTINCT FROM last_value) AS can_differ
-- Qualified, the sort reads the integer count, not the text label that shares its name.
FROM mta_selected GROUP BY 1 ORDER BY MIN(mta_selected.distinct_values)
