-- Closed tickets the help desk reported without a close time: no close date or resolution time can count them.
SELECT COUNT(*) AS undated_closed
FROM `DATASET.obt_customer_support_tickets`
WHERE WITH(selected_calendar AS STRUCT(DATE(ticket_created_at_local_datetime) AS date), {{date}})
  -- The table is partitioned by the UTC creation time.
  AND WITH(source_date AS DATE(ticket_created_at),
-- @include local_day_cover
  )
  [[AND {{store}}]] AND LOWER(ticket_status) = 'closed' AND ticket_closed_at IS NULL AND NOT COALESCE(is_ticket_spam, FALSE)
