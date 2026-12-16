-- @include mta_journeys
SELECT COUNT(*) AS modeled_purchases, SUM(purchase_revenue) AS attributable_revenue FROM mta_selected
