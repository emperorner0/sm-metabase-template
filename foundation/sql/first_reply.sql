-- A desk's median counts every customer ticket opened on the selected days, each at its time to the
-- first public agent message. A ticket still waiting for one (none recorded and not closed) counts at
-- its age at the data cutoff: the latest time the store's tickets show, skipping any dated after now,
-- so one bad timestamp never ages every ticket. Those ages can only grow, so while any ticket waits
-- the median is a lower bound that can still rise. A ticket closed without a response has no
-- response time and is left out. The App Starter uses the same rule.
WITH opened AS (
 SELECT * FROM (
  SELECT *, MAX(IF(latest <= CURRENT_TIMESTAMP(), latest, NULL)) OVER (PARTITION BY sm_store_id) AS cutoff
  FROM (
   -- The ticket's creation day in its store's time zone, which the date filter uses.
   SELECT sm_store_id,sm_ticket_key,source_system,ticket_created_at,ticket_communication_channel,ticket_status,is_ticket_from_agent,is_ticket_spam,
    GREATEST(ticket_created_at, IFNULL(ticket_updated_at, ticket_created_at), IFNULL(ticket_closed_at, ticket_created_at),
     IFNULL(ticket_last_message_at, ticket_created_at)) AS latest,
    DATE(ticket_created_at_local_datetime) AS date
   FROM `DATASET.obt_customer_support_tickets` WHERE TRUE [[AND {{store}}]]
  ) tickets
 ) selected_calendar
 WHERE {{date}} AND is_ticket_from_agent IS FALSE AND NOT COALESCE(is_ticket_spam, FALSE)
),
replies AS (SELECT t.sm_store_id,t.sm_ticket_key,t.ticket_communication_channel,t.ticket_created_at,t.source_system,t.ticket_status,t.cutoff,MIN(m.message_sent_at) AS first_reply
FROM opened t LEFT JOIN `DATASET.obt_customer_support_ticket_messages` m ON t.sm_store_id=m.sm_store_id AND t.sm_ticket_key=m.sm_ticket_key
 AND m.is_message_from_agent AND m.is_message_public AND m.message_sent_at>=t.ticket_created_at GROUP BY 1,2,3,4,5,6,7),
waits AS (SELECT *,
 CASE WHEN first_reply IS NOT NULL THEN TIMESTAMP_DIFF(first_reply,ticket_created_at,SECOND)/3600
  WHEN IFNULL(LOWER(ticket_status),'') != 'closed' THEN TIMESTAMP_DIFF(cutoff,ticket_created_at,SECOND)/3600 END AS reply_hours
FROM replies)
SELECT source_system,
-- @include ticket_channel
  AS channel,COUNT(*) AS opened_count,COUNT(first_reply) AS replied_count,
 ROUND(APPROX_QUANTILES(reply_hours,100)[SAFE_OFFSET(50)],1) AS first_reply_hours
FROM waits GROUP BY source_system,channel ORDER BY opened_count DESC,source_system,channel
