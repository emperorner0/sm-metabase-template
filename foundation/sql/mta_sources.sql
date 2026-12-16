SELECT COALESCE(source_system, 'Unknown') AS source_system, COUNT(*) AS purchases,
 SAFE_DIVIDE(COUNT(*), SUM(COUNT(*)) OVER ()) AS purchase_share, SUM(purchase_order_revenue) AS revenue
FROM `EXPERIMENTAL.obt_purchase_journeys_with_mta_models`
WHERE sm_event_name = 'purchase' [[AND {{store}}]] AND {{date}}
GROUP BY 1 ORDER BY purchases DESC, source_system
