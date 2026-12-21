-- @include mta_order_scope
, -- Multi-touch attribution in the Model dimension (published values: marketing_channel, ad, campaign,
-- ad_group, landing_page, email_sms). One row per touch with that dimension's value and credit; the
-- Date filter selects purchase dates and never cuts a journey's touches.
mta_touches AS (
 SELECT sm_store_id, purchase_sm_order_key, sm_event_name='purchase' AS is_purchase, purchase_order_revenue,
  -- Channels read as words, as in the App Starter (formatLabel): google_search_non_brand is Google search non brand.
  CASE {{mta_dimension}} WHEN 'marketing_channel' THEN CONCAT(UPPER(SUBSTR(REPLACE(TRIM(dimension_value.marketing_channel), '_', ' '), 1, 1)),
     SUBSTR(REPLACE(TRIM(dimension_value.marketing_channel), '_', ' '), 2)) WHEN 'ad' THEN dimension_value.ad
   WHEN 'campaign' THEN dimension_value.campaign WHEN 'ad_group' THEN dimension_value.ad_group
   WHEN 'landing_page' THEN dimension_value.landing_page WHEN 'email_sms' THEN dimension_value.email_sms END AS touch_value,
  CASE {{mta_dimension}} WHEN 'marketing_channel' THEN first_touch_revenue_impact.marketing_channel WHEN 'ad' THEN first_touch_revenue_impact.ad
   WHEN 'campaign' THEN first_touch_revenue_impact.campaign WHEN 'ad_group' THEN first_touch_revenue_impact.ad_group
   WHEN 'landing_page' THEN first_touch_revenue_impact.landing_page WHEN 'email_sms' THEN first_touch_revenue_impact.email_sms END AS first_revenue,
  CASE {{mta_dimension}} WHEN 'marketing_channel' THEN last_touch_revenue_impact.marketing_channel WHEN 'ad' THEN last_touch_revenue_impact.ad
   WHEN 'campaign' THEN last_touch_revenue_impact.campaign WHEN 'ad_group' THEN last_touch_revenue_impact.ad_group
   WHEN 'landing_page' THEN last_touch_revenue_impact.landing_page WHEN 'email_sms' THEN last_touch_revenue_impact.email_sms END AS last_revenue,
  CASE {{mta_dimension}} WHEN 'marketing_channel' THEN linear_revenue_impact.marketing_channel WHEN 'ad' THEN linear_revenue_impact.ad
   WHEN 'campaign' THEN linear_revenue_impact.campaign WHEN 'ad_group' THEN linear_revenue_impact.ad_group
   WHEN 'landing_page' THEN linear_revenue_impact.landing_page WHEN 'email_sms' THEN linear_revenue_impact.email_sms END AS linear_revenue,
  CASE {{mta_dimension}} WHEN 'marketing_channel' THEN first_touch_conversion_impact.marketing_channel WHEN 'ad' THEN first_touch_conversion_impact.ad
   WHEN 'campaign' THEN first_touch_conversion_impact.campaign WHEN 'ad_group' THEN first_touch_conversion_impact.ad_group
   WHEN 'landing_page' THEN first_touch_conversion_impact.landing_page WHEN 'email_sms' THEN first_touch_conversion_impact.email_sms END AS first_conversions,
  CASE {{mta_dimension}} WHEN 'marketing_channel' THEN last_touch_conversion_impact.marketing_channel WHEN 'ad' THEN last_touch_conversion_impact.ad
   WHEN 'campaign' THEN last_touch_conversion_impact.campaign WHEN 'ad_group' THEN last_touch_conversion_impact.ad_group
   WHEN 'landing_page' THEN last_touch_conversion_impact.landing_page WHEN 'email_sms' THEN last_touch_conversion_impact.email_sms END AS last_conversions,
  CASE {{mta_dimension}} WHEN 'marketing_channel' THEN linear_conversion_impact.marketing_channel WHEN 'ad' THEN linear_conversion_impact.ad
   WHEN 'campaign' THEN linear_conversion_impact.campaign WHEN 'ad_group' THEN linear_conversion_impact.ad_group
   WHEN 'landing_page' THEN linear_conversion_impact.landing_page WHEN 'email_sms' THEN linear_conversion_impact.email_sms END AS linear_conversions,
  -- Journey fields, read from the purchase row.
  CASE {{mta_dimension}} WHEN 'marketing_channel' THEN sm_is_purchase_attributable_by.marketing_channels WHEN 'ad' THEN sm_is_purchase_attributable_by.ads
   WHEN 'campaign' THEN sm_is_purchase_attributable_by.campaigns WHEN 'ad_group' THEN sm_is_purchase_attributable_by.ad_groups
   WHEN 'landing_page' THEN sm_is_purchase_attributable_by.landing_pages WHEN 'email_sms' THEN sm_is_purchase_attributable_by.email_sms END AS attributable,
  CASE {{mta_dimension}} WHEN 'marketing_channel' THEN unique_dimension_value_count.marketing_channels WHEN 'ad' THEN unique_dimension_value_count.ads
   WHEN 'campaign' THEN unique_dimension_value_count.campaigns WHEN 'ad_group' THEN unique_dimension_value_count.ad_groups
   WHEN 'landing_page' THEN unique_dimension_value_count.landing_pages WHEN 'email_sms' THEN unique_dimension_value_count.email_sms END AS distinct_values,
  CASE {{mta_dimension}} WHEN 'marketing_channel' THEN days_to_conversion.marketing_channel WHEN 'ad' THEN days_to_conversion.ad
   WHEN 'campaign' THEN days_to_conversion.campaign WHEN 'ad_group' THEN days_to_conversion.ad_group
   WHEN 'landing_page' THEN days_to_conversion.landing_page WHEN 'email_sms' THEN days_to_conversion.email_sms END AS days_to_conversion
 FROM (SELECT *, DATE(purchase_local_datetime) AS date FROM `EXPERIMENTAL.obt_purchase_journeys_with_mta_models`) selected_calendar
 WHERE {{date}} AND EXISTS (SELECT 1 FROM mta_scope o WHERE o.sm_store_id = selected_calendar.sm_store_id
   AND o.sm_order_key = selected_calendar.purchase_sm_order_key)
), mta_journeys AS (
 -- A journey's first and last touch values are the touches that model credits.
 SELECT sm_store_id, purchase_sm_order_key, COUNTIF(is_purchase) AS purchase_rows,
  LOGICAL_OR(is_purchase AND attributable) AS attributable,
  MAX(IF(is_purchase, distinct_values, NULL)) AS distinct_values,
  MAX(IF(is_purchase, days_to_conversion, NULL)) AS days_to_conversion,
  MAX(IF(is_purchase, purchase_order_revenue, NULL)) AS purchase_revenue,
  MAX(IF(first_conversions = 1, touch_value, NULL)) AS first_value,
  MAX(IF(last_conversions = 1, touch_value, NULL)) AS last_value
 FROM mta_touches GROUP BY 1, 2
), mta_selected AS (
 -- Attributable journeys in the dimension with at least Minimum distinct values. At 1 or below every
 -- attributable journey counts, including one whose distinct count is 0, as Attribution health counts it.
 SELECT * FROM mta_journeys
 WHERE purchase_rows = 1 AND attributable AND (distinct_values >= {{mta_min_values}} OR {{mta_min_values}} <= 1)
   -- The tables show a missing value as Unknown, so the filters match it by that name. A channel matches
   -- by its shown name or its stored code (google_search_non_brand). The channel expression here must stay the one in
   -- mta_touches; tests/test_installed_sql.py filters by both names.
   [[AND COALESCE(first_value, 'Unknown') = IF({{mta_dimension}} = 'marketing_channel', CONCAT(UPPER(SUBSTR(REPLACE(TRIM({{mta_first_value}}), '_', ' '), 1, 1)),
      SUBSTR(REPLACE(TRIM({{mta_first_value}}), '_', ' '), 2)), {{mta_first_value}})]]
   [[AND COALESCE(last_value, 'Unknown') = IF({{mta_dimension}} = 'marketing_channel', CONCAT(UPPER(SUBSTR(REPLACE(TRIM({{mta_last_value}}), '_', ' '), 1, 1)),
      SUBSTR(REPLACE(TRIM({{mta_last_value}}), '_', ' '), 2)), {{mta_last_value}})]]
)
