WITH source_records AS (
  SELECT IF(order_created_at <= CURRENT_TIMESTAMP(), TIMESTAMP_DIFF(CURRENT_TIMESTAMP(), order_created_at, HOUR), NULL) AS age_hours,
-- @include open_order
    AS is_open
  FROM `DATASET.rpt_shopify_order_fulfillment`
  WHERE TRUE [[AND {{store}}]]
),
-- @include queue_age_bands
