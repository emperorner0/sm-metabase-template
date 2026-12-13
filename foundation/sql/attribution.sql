-- @include assigned_channels
, ranked AS (
 SELECT *, ROW_NUMBER() OVER(PARTITION BY marketing_channel IN ('No signals','No primary channel','Conflicting primary channels') ORDER BY marketing_channel IN ('(none)','(other)') DESC,attributed_orders DESC,marketing_channel) AS channel_rank FROM shares
), kept AS (
 -- The rollup's group key is NULL, never a channel, so a real channel of the same name stays its own row.
 SELECT IF(channel_rank>95, NULL, marketing_channel) AS kept_channel, attributed_orders, assigned_share, placeholder_share FROM ranked
)
SELECT REPLACE(COALESCE(kept_channel, 'All other channels'), '_', ' ') AS marketing_channel,
 MAX(assigned_share) AS assigned_share, MAX(placeholder_share) AS placeholder_share,
 SUM(attributed_orders) AS attributed_orders, SUM(SUM(attributed_orders)) OVER () AS eligible_order_count,
 SAFE_DIVIDE(SUM(attributed_orders),SUM(SUM(attributed_orders)) OVER ()) AS share_of_orders_shown
FROM kept GROUP BY kept_channel ORDER BY kept_channel IS NULL, attributed_orders DESC, marketing_channel
