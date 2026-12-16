SELECT DATE(ticket_created_at_local_datetime) AS day, COUNT(DISTINCT sm_ticket_key) AS tickets_received
FROM `DATASET.obt_customer_support_tickets`
WHERE WITH(selected_calendar AS STRUCT(DATE(ticket_created_at_local_datetime) AS date), {{date}})
  -- The table is partitioned by the UTC creation time.
  AND WITH(source_date AS DATE(ticket_created_at),
-- @include local_day_cover
  )
  [[AND {{store}}]] AND NOT COALESCE(is_ticket_spam, FALSE) GROUP BY day ORDER BY day
