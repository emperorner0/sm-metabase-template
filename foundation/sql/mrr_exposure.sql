SELECT subscription_currency_code AS currency, platform,
 COALESCE(SUM(IF(is_active AND NOT is_bundle_component, subscription_mrr, NULL)), 0) AS monthly_run_rate,
 COUNTIF((is_active OR is_dunning) AND NOT is_bundle_component AND subscription_mrr IS NULL) AS unknown_mrr_subscriptions,
 IF(LOWER(platform) IN ('recharge','skio'),
    COALESCE(SUM(IF(is_dunning AND NOT is_active AND NOT is_bundle_component,subscription_mrr,NULL)), 0), NULL) AS at_risk_mrr,
 IF(LOWER(platform) IN ('recharge','skio'),
    COALESCE(SUM(IF(is_dunning AND is_active AND NOT is_bundle_component,subscription_mrr,NULL)), 0), NULL) AS active_recovery_mrr,
 COUNTIF(is_bundle_component AND (is_active OR is_dunning)) AS excluded_bundles
FROM `DATASET.dim_subscriptions` WHERE TRUE [[AND {{store}}]] AND subscription_currency_code IS NOT NULL
GROUP BY currency, platform ORDER BY monthly_run_rate DESC, currency, platform
