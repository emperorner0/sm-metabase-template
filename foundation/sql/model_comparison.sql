WITH channels AS (
  SELECT COALESCE(dimension_value.marketing_channel, 'Unknown') AS channel,
    SUM(first_touch_conversion_impact.marketing_channel) AS first_credit,
    SUM(last_touch_conversion_impact.marketing_channel) AS last_credit
  FROM `EXPERIMENTAL.obt_purchase_journeys_with_mta_models` WHERE TRUE [[AND {{store}}]] AND {{date}}
  GROUP BY channel HAVING first_credit > 0 OR last_credit > 0
), ranked AS (
  SELECT *, ROW_NUMBER() OVER (ORDER BY COALESCE(first_credit, 0) + COALESCE(last_credit, 0) DESC, channel) AS channel_rank,
    COUNT(*) OVER () AS channel_count
  FROM channels
), kept AS (
  -- The rollup's group key is NULL, never a channel, so a real channel of the same name stays its own row.
  SELECT IF(channel_count > 100 AND channel_rank > 99, NULL, channel) AS kept_channel, channel_rank, first_credit, last_credit FROM ranked
)
SELECT REPLACE(COALESCE(kept_channel, 'All other channels'), '_', ' ') AS channel, SUM(first_credit) AS first_credit, SUM(last_credit) AS last_credit
FROM kept GROUP BY kept_channel ORDER BY MIN(channel_rank)
