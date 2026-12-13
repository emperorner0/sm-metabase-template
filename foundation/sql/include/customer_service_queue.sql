WITH open_tickets AS (
  SELECT sm_store_id, sm_ticket_key, ticket_id, ticket_subject, ticket_status, ticket_created_at, ticket_url,
    IF(ticket_created_at <= CURRENT_TIMESTAMP(), TIMESTAMP_DIFF(CURRENT_TIMESTAMP(), ticket_created_at, HOUR), NULL) AS age_hours,
    COALESCE(NULLIF(TRIM(ticket_priority), ''), 'No priority') AS priority,
-- @include ticket_team
    AS team,
-- @include ticket_channel
    AS channel,
    COALESCE(NULLIF(TRIM(ticket_assignee_full_name), ''), 'Unassigned') AS assignee
  FROM `DATASET.obt_customer_support_tickets`
  WHERE TRUE [[AND {{store}}]] AND LOWER(ticket_status) = 'open' AND NOT COALESCE(is_ticket_spam, FALSE)
)
SELECT ticket_id, COALESCE(NULLIF(TRIM(ticket_subject), ''), 'No subject') AS subject, ticket_status, age_hours,
  priority, team, channel, assignee,
  -- Only a web address opens as a link.
  IF(STARTS_WITH(ticket_url, 'https://'), ticket_url, NULL) AS help_desk_url
FROM open_tickets
-- The filters narrow every open ticket before the 100 oldest are kept, so a ticket beyond
-- them can be found.
WHERE TRUE
  [[AND (
-- @include age_band
  ) = {{ticket_waiting}}]]
  [[AND priority = {{ticket_priority}}]] [[AND team = {{ticket_team}}]] [[AND channel = {{ticket_channel}}]]
  [[AND (ticket_id = TRIM({{ticket_search}})
    OR STRPOS(LOWER(IFNULL(ticket_subject, '')), LOWER(TRIM({{ticket_search}}))) > 0)]]
ORDER BY ticket_created_at ASC NULLS LAST, sm_ticket_key, sm_store_id
LIMIT 100
