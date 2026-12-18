-- A desk's median counts every customer ticket opened on the selected days, each at its time to the
-- first public agent message. A ticket still waiting for one (none recorded and not closed) counts at
-- its age at the data cutoff: the latest time the store's tickets show. A time after now is bad data
-- and is skipped column by column, so it never ages every ticket or hides the rest of its row. Those
-- ages can only grow, so while any ticket waits the median is a lower bound that can still rise. A
-- ticket closed without a response has no response time and is left out. The share within 24 hours
-- counts only tickets created at least 24 hours before the cutoff, so each outcome is final: a newer
-- ticket is left out whether or not it has a response, since counting its fast ones alone would
-- overstate the share. The App Starter uses the same median and share, with a cutoff read from tickets
-- created since the day before the period.
WITH opened AS (
 SELECT * FROM (
  SELECT *, MAX(latest) OVER (PARTITION BY sm_store_id) AS cutoff
  FROM (
   -- The ticket's creation day in its store's time zone, which the date filter uses.
   SELECT sm_store_id,sm_ticket_key,source_system,ticket_created_at,ticket_communication_channel,ticket_status,is_ticket_from_agent,is_ticket_spam,
    IF(ticket_created_at <= CURRENT_TIMESTAMP(), GREATEST(ticket_created_at,
     IF(ticket_updated_at <= CURRENT_TIMESTAMP(), ticket_updated_at, ticket_created_at),
     IF(ticket_closed_at <= CURRENT_TIMESTAMP(), ticket_closed_at, ticket_created_at),
     IF(ticket_last_message_at <= CURRENT_TIMESTAMP(), ticket_last_message_at, ticket_created_at)), NULL) AS latest,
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
  WHEN IFNULL(LOWER(ticket_status),'') != 'closed' AND ticket_created_at <= cutoff THEN TIMESTAMP_DIFF(cutoff,ticket_created_at,SECOND)/3600 END AS reply_hours
FROM replies)
SELECT source_system,
-- @include ticket_channel
  AS channel,COUNT(*) AS opened_count,COUNT(first_reply) AS replied_count,
 ROUND(APPROX_QUANTILES(reply_hours,100)[SAFE_OFFSET(50)],1) AS first_reply_hours,
 SAFE_DIVIDE(COUNTIF(ticket_created_at <= TIMESTAMP_SUB(cutoff, INTERVAL 24 HOUR) AND first_reply <= TIMESTAMP_ADD(ticket_created_at, INTERVAL 24 HOUR)),
  COUNTIF(ticket_created_at <= TIMESTAMP_SUB(cutoff, INTERVAL 24 HOUR) AND reply_hours IS NOT NULL)) AS replied_within_target_share
FROM waits GROUP BY source_system,channel ORDER BY opened_count DESC,source_system,channel
