-- Every day BigQuery's DATE type holds, as `date`, for evaluating a Metabase date filter on
-- calendar days. One array per year covers the domain without exceeding BigQuery's array
-- size limit.
SELECT date FROM UNNEST(GENERATE_ARRAY(1, 9999)) year
CROSS JOIN UNNEST(GENERATE_DATE_ARRAY(DATE(year, 1, 1), DATE(year, 12, 31))) date
