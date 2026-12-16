SELECT subscription_id, subscription_status, CAST(subscription_created_at AS STRING) AS created_utc
FROM `DATASET.obt_subscriptions`
WHERE WITH(selected_calendar AS STRUCT(subscription_created_date AS date), {{date}})
  -- The table is partitioned by the UTC creation time; the published signup day is a store's local day.
  AND WITH(source_date AS DATE(subscription_created_at),
-- @include local_day_cover
  )
  [[AND {{store}}]]
ORDER BY subscription_created_at DESC, subscription_id
LIMIT 100
