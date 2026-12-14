SELECT subscription_id, subscription_status, CAST(subscription_created_at AS STRING) AS created_utc
FROM `DATASET.obt_subscriptions`
WHERE {{date}} [[AND {{store}}]]
ORDER BY subscription_created_at DESC, subscription_id
LIMIT 100
