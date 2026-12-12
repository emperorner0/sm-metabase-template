-- @include as_of
-- The acquisition sales channel cohorts are read for: the one chosen, else the first valid
-- sales channel with first-month customers for the scoped stores in the twelve cohort months,
-- in the catalog's order (Online DTC first; one rank per channel, as the App Starter picks it).
-- Cohorts of different channels never mix.
available_acquisition AS (
  SELECT DISTINCT sm_channel
  FROM `DATASET.rpt_cohort_ltv_by_first_valid_purchase_attribute_no_product_filters`
  WHERE sm_order_line_type = 'all_orders'
    AND acquisition_order_filter_dimension = 'no_filters'
    AND months_since_first_order = 0
    AND cohort_month BETWEEN DATE_SUB((SELECT month FROM as_of), INTERVAL 11 MONTH) AND (SELECT month FROM as_of)
    AND sm_channel IN ('online_dtc', 'amazon', 'walmart.com', 'target.com', 'ebay', 'etsy', 'shopify_marketplace_connect_unknown_marketplace')
    [[AND {{store}}]]
),
acquisition AS (
  SELECT COALESCE([[{{acquisition_channel}},]] (
    SELECT sm_channel FROM available_acquisition
    ORDER BY CASE sm_channel
      WHEN 'online_dtc' THEN 1 WHEN 'amazon' THEN 2 WHEN 'walmart.com' THEN 3 WHEN 'target.com' THEN 4
      WHEN 'ebay' THEN 5 WHEN 'etsy' THEN 6 WHEN 'shopify_marketplace_connect_unknown_marketplace' THEN 7
    END
    LIMIT 1
  )) AS channel
),
