SELECT FORMAT_DATE('%B %Y', cohort_month) AS signup_month, SUM(IF(months_since_signup=0, cohort_size, NULL)) AS people,
  ROUND(100 * SAFE_DIVIDE(SUM(IF(months_since_signup=1, retained_subscribers, NULL)), SUM(IF(months_since_signup=1, cohort_size, NULL))), 1) AS month_1,
  ROUND(100 * SAFE_DIVIDE(SUM(IF(months_since_signup=2, retained_subscribers, NULL)), SUM(IF(months_since_signup=2, cohort_size, NULL))), 1) AS month_2,
  ROUND(100 * SAFE_DIVIDE(SUM(IF(months_since_signup=3, retained_subscribers, NULL)), SUM(IF(months_since_signup=3, cohort_size, NULL))), 1) AS month_3,
  ROUND(100 * SAFE_DIVIDE(SUM(IF(months_since_signup=6, retained_subscribers, NULL)), SUM(IF(months_since_signup=6, cohort_size, NULL))), 1) AS month_6,
  ROUND(100 * SAFE_DIVIDE(SUM(IF(months_since_signup=12, retained_subscribers, NULL)), SUM(IF(months_since_signup=12, cohort_size, NULL))), 1) AS month_12
FROM `DATASET.rpt_subscription_signup_cohort_retention`
 LEFT JOIN STORE_CALENDAR_ROSTER USING (sm_store_id) WHERE TRUE [[AND {{store}}]]
 AND cohort_month >= DATE_SUB(DATE_TRUNC(STORE_LOCAL_TODAY, MONTH), INTERVAL 18 MONTH)
 -- The same months as constants BigQuery prunes by, a month wider for stores a day ahead or behind.
 AND cohort_month BETWEEN DATE_SUB(DATE_TRUNC(CURRENT_DATE('REPORTING_TIME_ZONE'), MONTH), INTERVAL 19 MONTH) AND CURRENT_DATE('REPORTING_TIME_ZONE')
 AND DATE_ADD(cohort_month, INTERVAL months_since_signup MONTH) < DATE_TRUNC(STORE_LOCAL_TODAY, MONTH)
GROUP BY cohort_month ORDER BY cohort_month DESC
