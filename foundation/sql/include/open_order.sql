  -- An order with units still to ship: unfulfilled or partly fulfilled, with fulfillable units left
  -- or none recorded. The App Starter's fulfillment queue uses the same rule.
  (order_fulfillment_status IN ('unfulfilled', 'partial') AND (fulfillable_quantity > 0 OR fulfillable_quantity IS NULL))
