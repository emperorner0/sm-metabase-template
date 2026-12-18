store_starts AS (
  SELECT sm_store_id, MIN(date) AS first_date
  FROM `DATASET.rpt_executive_summary_daily`
  WHERE TRUE [[AND {{store}}]]
  GROUP BY sm_store_id
),
