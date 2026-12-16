WITH source_records AS (
  SELECT IF(ticket_created_at <= CURRENT_TIMESTAMP(), TIMESTAMP_DIFF(CURRENT_TIMESTAMP(), ticket_created_at, HOUR), NULL) AS age_hours,
    TRUE AS is_open
  FROM `DATASET.obt_customer_support_tickets`
  WHERE
-- @include open_ticket
    [[AND {{store}}]]
  UNION ALL
  (SELECT NULL, FALSE FROM `DATASET.obt_customer_support_tickets`
   WHERE TRUE [[AND {{store}}]] LIMIT 1)
),
-- @include queue_age_bands
