-- TRUE for a UTC day that can hold a record of a selected store-local day: a store's local day is
-- its UTC day or the day either side. Each term compares a constant shift of the day with the Date
-- filter's constant dates, so BigQuery reads only those UTC partitions; the filter on the local day
-- still picks each row. Wrap it as WITH(source_date AS <the UTC day>, <this include>).
WITH(selected_calendar AS STRUCT(source_date AS date), {{date}})
OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 1 DAY) AS date), {{date}})
OR WITH(selected_calendar AS STRUCT(DATE_SUB(source_date, INTERVAL 1 DAY) AS date), {{date}})
