-- A negative denominator would reverse the direction of the reported change.
  IF(comparison.net_revenue > 0, SAFE_DIVIDE(selection.net_revenue, comparison.net_revenue) - 1, NULL)
