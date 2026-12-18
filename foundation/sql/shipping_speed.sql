-- A week's median counts every order created in it, each at its hours to first shipment and, once
-- dispatched, its hours in transit. An order not yet shipped that is still open, or one in transit
-- without a delivery, counts at its age at the data cutoff: the latest time the store's rows show. A
-- time after now is bad data and is skipped column by column, so it never ages every order or hides
-- the rest of its row, and a dispatch after the cutoff has not started. Those ages can only grow, so
-- while any order is still running the week's median is a lower bound that can still rise. An order
-- with no shipment time that is not open (fulfilled with no time, or with nothing left to ship), or a
-- finish before its start, has no duration and is left out. The share shipped within 48 hours counts
-- only orders created at least 48 hours before the cutoff, so each outcome is final: a newer order is
-- left out whether or not it has shipped, since counting its fast ones alone would overstate the share.
-- The App Starter uses the same rules.
SELECT DATE_TRUNC(date, WEEK(MONDAY)) AS created_week,COUNT(*) AS eligible_orders,
 COUNTIF(first_fulfilled_at >= order_created_at) AS observed_ships,
 ROUND(APPROX_QUANTILES(ship_hours,100)[SAFE_OFFSET(50)],1) AS fulfill_hours,
 SAFE_DIVIDE(COUNTIF(order_created_at <= TIMESTAMP_SUB(cutoff, INTERVAL 48 HOUR) AND first_fulfilled_at >= order_created_at AND first_fulfilled_at <= TIMESTAMP_ADD(order_created_at, INTERVAL 48 HOUR)),
  COUNTIF(order_created_at <= TIMESTAMP_SUB(cutoff, INTERVAL 48 HOUR) AND ship_hours IS NOT NULL)) AS shipped_within_target_share,
 COUNTIF(first_delivered_at >= first_in_transit_at) AS observed_deliveries,
 ROUND(APPROX_QUANTILES(transit_hours,100)[SAFE_OFFSET(50)],1) AS transit_hours
FROM (
 SELECT *,
  CASE WHEN first_fulfilled_at >= order_created_at THEN TIMESTAMP_DIFF(first_fulfilled_at,order_created_at,MINUTE)/60
   WHEN first_fulfilled_at IS NULL AND order_created_at <= cutoff AND
-- @include open_order
   THEN TIMESTAMP_DIFF(cutoff,order_created_at,MINUTE)/60 END AS ship_hours,
  CASE WHEN first_delivered_at >= first_in_transit_at THEN TIMESTAMP_DIFF(first_delivered_at,first_in_transit_at,MINUTE)/60
   WHEN first_in_transit_at <= cutoff AND first_delivered_at IS NULL THEN TIMESTAMP_DIFF(cutoff,first_in_transit_at,MINUTE)/60 END AS transit_hours
 FROM (
  SELECT *, MAX(latest) OVER (PARTITION BY sm_store_id) AS cutoff
  FROM (
   -- The order's creation day in its store's time zone, which the date filter and weeks both use.
   SELECT sm_store_id, order_created_at, first_fulfilled_at, first_in_transit_at, first_delivered_at, order_fulfillment_status, fulfillable_quantity,
    IF(order_created_at <= CURRENT_TIMESTAMP(), GREATEST(order_created_at,
     IF(first_fulfilled_at <= CURRENT_TIMESTAMP(), first_fulfilled_at, order_created_at),
     IF(first_in_transit_at <= CURRENT_TIMESTAMP(), first_in_transit_at, order_created_at),
     IF(first_delivered_at <= CURRENT_TIMESTAMP(), first_delivered_at, order_created_at)), NULL) AS latest,
    COALESCE(SAFE.DATE(order_created_at, roster_timezone), DATE(order_created_at, 'REPORTING_TIME_ZONE')) AS date
   FROM `DATASET.rpt_shopify_order_fulfillment` LEFT JOIN STORE_CALENDAR_ROSTER USING (sm_store_id) WHERE TRUE [[AND {{store}}]]
  ) orders
 ) dated
) selected_calendar WHERE {{date}} GROUP BY created_week ORDER BY created_week
