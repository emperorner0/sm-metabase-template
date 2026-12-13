SELECT MAX(IF(order_created_at <= CURRENT_TIMESTAMP(), TIMESTAMP_DIFF(CURRENT_TIMESTAMP(), order_created_at, HOUR), NULL)) AS oldest_hours,
  SUM(fulfillable_quantity) AS known_units, COUNTIF(order_fulfillment_status = 'partial') AS partial_orders
FROM `DATASET.rpt_shopify_order_fulfillment`
WHERE order_fulfillment_status IN ('unfulfilled', 'partial') AND (fulfillable_quantity > 0 OR fulfillable_quantity IS NULL)
  [[AND {{store}}]]
