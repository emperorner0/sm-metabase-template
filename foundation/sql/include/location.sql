-- Shipping country and region of an obt_orders row, as select-list lines: country codes
-- upper-cased with blanks shown as (unknown), and US states reduced to their two-letter
-- codes whether written as codes, ISO subdivisions or names.
  COALESCE(NULLIF(NULLIF(UPPER(TRIM(order_shipping_country_code)), ''), '(UNKNOWN)'), '(unknown)') AS country,
  CASE
    WHEN COALESCE(NULLIF(NULLIF(UPPER(TRIM(order_shipping_country_code)), ''), '(UNKNOWN)'), '(unknown)') = 'US' THEN CASE REPLACE(UPPER(TRIM(order_shipping_state)), '.', '')
-- @include us_regions
      ELSE COALESCE(NULLIF(NULLIF(UPPER(TRIM(order_shipping_state)), ''), '(UNKNOWN)'), '(unknown)') END
    ELSE COALESCE(NULLIF(NULLIF(UPPER(TRIM(order_shipping_state)), ''), '(UNKNOWN)'), '(unknown)')
  END AS region,
