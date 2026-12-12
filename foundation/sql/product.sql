WITH
-- @include product_ranked
SELECT
-- @include product_columns
FROM shared
WHERE CASE {{product_ranking}}
  WHEN 'current' THEN period_presence = 'Selected period only' AND value IS NOT NULL
  WHEN 'prior' THEN period_presence = 'Comparison only' AND compare_value IS NOT NULL
  WHEN 'gainers' THEN value_difference > 0
  WHEN 'decliners' THEN value_difference < 0
  ELSE value IS NOT NULL
END
ORDER BY
  CASE {{product_ranking}}
    WHEN 'prior' THEN compare_value
    WHEN 'gainers' THEN value_difference
    WHEN 'decliners' THEN -value_difference
    ELSE value
  END DESC,
  product_key
LIMIT 10
