, reasons AS (
 SELECT * FROM UNNEST([
   STRUCT(1 AS position, 'creditable' AS reason, 'Creditable to a channel' AS label),
   (2, 'not_tracked', 'No tracked journey'), (3, 'purchase_only', 'Only the purchase was recorded'),
   (4, 'email_sms_only', 'Email or SMS, no creditable channel'), (5, 'unmatched_tags', 'Tagged, but no channel rule matches'),
   (6, 'excluded_channel', 'Ineligible visit or channel'), (7, 'untagged', 'Only untagged visits')])
)
