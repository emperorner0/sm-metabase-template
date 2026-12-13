-- The age band of a record's age_hours, its whole hours since creation (NULL when the creation
-- time is missing or in the future). The age charts group open records by it and the
-- fulfillment and support lists filter on it independently. The App Starter uses the same bands
-- (src/features/commerce/worklist-filters.ts).
CASE
  WHEN age_hours IS NULL THEN 'Age unknown'
  WHEN age_hours < 24 THEN 'Under 1 day'
  WHEN age_hours < 48 THEN '1–2 days'
  WHEN age_hours < 72 THEN '2–3 days'
  WHEN age_hours < 168 THEN '3–7 days'
  WHEN age_hours < 720 THEN '7–30 days'
  WHEN age_hours < 2160 THEN '30–90 days'
  ELSE '90+ days'
END
