-- A week's median counts every order that started in it. An order still open (unshipped, or
-- in transit without a delivery) has taken at least its age at the data cutoff, the latest
-- timestamp the store's rows hold. The median is known once it falls below the youngest open
-- order's age, since however long those orders take, they stay above it; until then it is
-- blank. A finish before its start, or a fulfilled order with no fulfillment time, has no
-- duration and is left out.
SELECT DATE_TRUNC(date, WEEK(MONDAY)) AS created_week,COUNT(*) AS eligible_orders,
 COUNTIF(fulfill_open = FALSE) AS observed_ships,
 IF(COUNTIF(fulfill_open) = 0 OR APPROX_QUANTILES(fulfill_lower,100)[SAFE_OFFSET(50)] < MIN(IF(fulfill_open,fulfill_lower,NULL)),
  ROUND(APPROX_QUANTILES(fulfill_lower,100)[SAFE_OFFSET(50)],1), NULL) AS fulfill_hours,
 COUNTIF(transit_open = FALSE) AS observed_deliveries,
 IF(COUNTIF(transit_open) = 0 OR APPROX_QUANTILES(transit_lower,100)[SAFE_OFFSET(50)] < MIN(IF(transit_open,transit_lower,NULL)),
  ROUND(APPROX_QUANTILES(transit_lower,100)[SAFE_OFFSET(50)],1), NULL) AS transit_hours
FROM (
 SELECT date,
  CASE WHEN first_fulfilled_at IS NULL AND IFNULL(order_fulfillment_status, '') != 'fulfilled' THEN TRUE
   WHEN first_fulfilled_at >= order_created_at THEN FALSE END AS fulfill_open,
  CASE WHEN first_fulfilled_at IS NULL AND IFNULL(order_fulfillment_status, '') != 'fulfilled' THEN TIMESTAMP_DIFF(cutoff,order_created_at,MINUTE)/60
   WHEN first_fulfilled_at >= order_created_at THEN TIMESTAMP_DIFF(first_fulfilled_at,order_created_at,MINUTE)/60 END AS fulfill_lower,
  CASE WHEN first_in_transit_at IS NULL THEN NULL WHEN first_delivered_at IS NULL THEN TRUE
   WHEN first_delivered_at >= first_in_transit_at THEN FALSE END AS transit_open,
  CASE WHEN first_in_transit_at IS NULL THEN NULL WHEN first_delivered_at IS NULL THEN TIMESTAMP_DIFF(cutoff,first_in_transit_at,MINUTE)/60
   WHEN first_delivered_at >= first_in_transit_at THEN TIMESTAMP_DIFF(first_delivered_at,first_in_transit_at,MINUTE)/60 END AS transit_lower
 FROM (
  -- The order's creation day in its store's time zone, which the date filter and weeks both use.
  SELECT order_created_at, first_fulfilled_at, first_in_transit_at, first_delivered_at, order_fulfillment_status,
   MAX(GREATEST(order_created_at, IFNULL(first_fulfilled_at, order_created_at), IFNULL(first_in_transit_at, order_created_at),
    IFNULL(first_delivered_at, order_created_at))) OVER (PARTITION BY sm_store_id) AS cutoff,
   COALESCE(SAFE.DATE(order_created_at, roster_timezone), DATE(order_created_at, 'REPORTING_TIME_ZONE')) AS date
  FROM `DATASET.rpt_shopify_order_fulfillment` LEFT JOIN STORE_CALENDAR_ROSTER USING (sm_store_id) WHERE TRUE [[AND {{store}}]]
 ) dated
) selected_calendar WHERE {{date}} GROUP BY created_week ORDER BY created_week
