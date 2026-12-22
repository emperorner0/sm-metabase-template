-- @include mta_credited
SELECT dimension_value, first_revenue, linear_revenue, last_revenue
FROM ranked WHERE value_rank <= 10 ORDER BY value_rank
