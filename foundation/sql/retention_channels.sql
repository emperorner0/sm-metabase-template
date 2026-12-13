WITH
-- @include acquisition
options AS (
  SELECT COALESCE(sm_channel, channel) AS sm_channel, sm_channel IS NOT NULL AS available,
    channel IS NOT NULL AS chosen
  FROM available_acquisition FULL JOIN acquisition ON sm_channel = channel
)
SELECT
-- @include channel_name
  AS acquisition_channel,
  CASE WHEN NOT available THEN 'No cohorts in this window'
    WHEN chosen THEN 'Showing' ELSE 'Available' END AS coverage
FROM options
WHERE sm_channel IS NOT NULL
ORDER BY chosen DESC, acquisition_channel
