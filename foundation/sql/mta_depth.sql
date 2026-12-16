-- @include mta_journeys
SELECT IF(distinct_values >= 10, '10 or more', CAST(distinct_values AS STRING)) AS distinct_values,
 COUNT(*) AS purchases, SAFE_DIVIDE(COUNT(*), SUM(COUNT(*)) OVER ()) AS purchase_share, SUM(purchase_revenue) AS revenue
-- Qualified, the sort reads the integer count, not the text label that shares its name.
FROM mta_selected GROUP BY 1 ORDER BY MIN(mta_selected.distinct_values)
