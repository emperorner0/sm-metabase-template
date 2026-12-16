SELECT MAX(IF(ticket_created_at <= CURRENT_TIMESTAMP(), TIMESTAMP_DIFF(CURRENT_TIMESTAMP(), ticket_created_at, HOUR), NULL)) AS oldest_hours,
  COUNTIF(NULLIF(TRIM(ticket_assignee_team_name), '') IS NULL) AS unassigned_tickets
FROM `DATASET.obt_customer_support_tickets`
WHERE
-- @include open_ticket
  [[AND {{store}}]]
