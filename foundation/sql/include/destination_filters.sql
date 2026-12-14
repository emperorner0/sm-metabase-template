[[AND UPPER(country) = UPPER(TRIM({{country}}))]]
-- Apply the same aliases to saved region filters as to the underlying orders.
[[AND UPPER(region) = CASE WHEN country = 'US' THEN CASE REPLACE(UPPER(TRIM({{region}})), '.', '')
-- @include us_regions
      ELSE UPPER(TRIM({{region}})) END
    ELSE UPPER(TRIM({{region}})) END]]
