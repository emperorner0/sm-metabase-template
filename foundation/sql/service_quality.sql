WITH closed AS (
  SELECT sm_store_id, sm_ticket_key, source_system, ticket_assignee_team_name, ticket_communication_channel,
    ticket_created_at, ticket_closed_at, ticket_csat_score, is_ticket_one_touch
  FROM `DATASET.obt_customer_support_tickets` WHERE TRUE [[AND {{store}}]] AND {{date}}
-- @include closed_ticket
), agent_replied AS (
  -- Tickets an agent answered publicly. Tickets closed without one (auto-closes) stay out of the median.
  SELECT DISTINCT m.sm_store_id, m.sm_ticket_key
  FROM `DATASET.obt_customer_support_ticket_messages` m
  JOIN closed c ON c.sm_store_id = m.sm_store_id AND c.sm_ticket_key = m.sm_ticket_key
  WHERE m.is_message_from_agent AND m.is_message_public
    AND m.message_sent_at BETWEEN c.ticket_created_at AND c.ticket_closed_at
), tickets AS (
  SELECT closed.*, agent_replied.sm_ticket_key IS NOT NULL AS is_agent_handled
  FROM closed LEFT JOIN agent_replied USING (sm_store_id, sm_ticket_key)
)
SELECT source_system,
-- @include ticket_team
  AS team,
-- @include ticket_channel
  AS channel, COUNT(*) AS closed_count,
 COUNTIF(is_agent_handled) AS agent_handled,
 ROUND(APPROX_QUANTILES(IF(is_agent_handled, TIMESTAMP_DIFF(ticket_closed_at,ticket_created_at,SECOND) / 3600.0, NULL),100)[SAFE_OFFSET(50)],1) AS resolution_hours,
 ROUND(100 * SAFE_DIVIDE(COUNTIF(is_ticket_one_touch), COUNT(*)), 1) AS single_message_pct,
 ROUND(AVG(SAFE_CAST(ticket_csat_score AS FLOAT64)),2) AS csat, COUNT(SAFE_CAST(ticket_csat_score AS FLOAT64)) AS responses,
 ROUND(100 * SAFE_DIVIDE(COUNT(SAFE_CAST(ticket_csat_score AS FLOAT64)), COUNT(*)), 1) AS csat_response_rate
FROM tickets GROUP BY source_system,team,channel ORDER BY closed_count DESC,source_system,team,channel LIMIT 100
