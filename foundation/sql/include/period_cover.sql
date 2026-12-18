-- TRUE for every source day the selected period or a comparison (periods) can include, as the Date
-- filter on that day moved forward: day d is in the selection moved back by s when d + s is in the
-- selection. Each term compares a constant shift of the day with the filter's constant dates, so
-- BigQuery prunes partitions and clustered blocks by them; the join to the period days still picks
-- each row. Wrap it as WITH(source_date AS <the source's day>, <this include>).
-- The fixed shifts cover every comparison but the previous period of a rolling selection: 7 days
-- (one day's previous), 364 days (the same weekday last year), and a month, a quarter and a year
-- (calendar periods, complete or to date, and last year; DATE_ADD keeps a longer month's last days
-- on the shorter month's last day, so they stay inside the selection). When a selection
-- starts on Feb 29, last year starts on Feb 28. Adding a year misses that first day,
-- so also shift by 366 days.
-- The previous period of a rolling selection of N days is the N days before it. With
-- 2^k <= N < 2^(k+1), the shifts 2^k and 2^(k+1) together reach 2^(k+1) days back without a
-- gap. A shift of 2^j is needed only when N >= 2^(j-1), and its gate, the day h = 2^(j-2) either
-- side, then passes every day; when N <= h it passes none, so a short selection reads no distant
-- copy. The shifts reach 2^16 days (179 years), so every rolling selection shorter than that is
-- covered whole. SAFE.DATE_ADD, IF and LEAST would stop BigQuery pruning, so a shift past
-- 9999-12-31 fails the query; only rows near the selected dates are read, so that needs a
-- selection reaching past the year 9775.
-- tests/test_installed_sql.py (PeriodCover) checks every kind of selection against periods.
WITH(selected_calendar AS STRUCT(source_date AS date), {{date}})
OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 7 DAY) AS date), {{date}})
OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 364 DAY) AS date), {{date}})
OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 366 DAY) AS date), {{date}})
OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 1 MONTH) AS date), {{date}})
OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 1 QUARTER) AS date), {{date}})
OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 1 YEAR) AS date), {{date}})
OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 1 DAY) AS date), {{date}})
OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 2 DAY) AS date), {{date}})
OR (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 4 DAY) AS date), {{date}})
  AND (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 3 DAY) AS date), {{date}}) OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 5 DAY) AS date), {{date}})))
OR (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 8 DAY) AS date), {{date}})
  AND (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 6 DAY) AS date), {{date}}) OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 10 DAY) AS date), {{date}})))
OR (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 16 DAY) AS date), {{date}})
  AND (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 12 DAY) AS date), {{date}}) OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 20 DAY) AS date), {{date}})))
OR (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 32 DAY) AS date), {{date}})
  AND (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 24 DAY) AS date), {{date}}) OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 40 DAY) AS date), {{date}})))
OR (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 64 DAY) AS date), {{date}})
  AND (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 48 DAY) AS date), {{date}}) OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 80 DAY) AS date), {{date}})))
OR (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 128 DAY) AS date), {{date}})
  AND (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 96 DAY) AS date), {{date}}) OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 160 DAY) AS date), {{date}})))
OR (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 256 DAY) AS date), {{date}})
  AND (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 192 DAY) AS date), {{date}}) OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 320 DAY) AS date), {{date}})))
OR (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 512 DAY) AS date), {{date}})
  AND (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 384 DAY) AS date), {{date}}) OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 640 DAY) AS date), {{date}})))
OR (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 1024 DAY) AS date), {{date}})
  AND (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 768 DAY) AS date), {{date}}) OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 1280 DAY) AS date), {{date}})))
OR (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 2048 DAY) AS date), {{date}})
  AND (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 1536 DAY) AS date), {{date}}) OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 2560 DAY) AS date), {{date}})))
OR (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 4096 DAY) AS date), {{date}})
  AND (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 3072 DAY) AS date), {{date}}) OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 5120 DAY) AS date), {{date}})))
OR (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 8192 DAY) AS date), {{date}})
  AND (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 6144 DAY) AS date), {{date}}) OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 10240 DAY) AS date), {{date}})))
OR (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 16384 DAY) AS date), {{date}})
  AND (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 12288 DAY) AS date), {{date}}) OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 20480 DAY) AS date), {{date}})))
OR (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 32768 DAY) AS date), {{date}})
  AND (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 24576 DAY) AS date), {{date}}) OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 40960 DAY) AS date), {{date}})))
OR (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 65536 DAY) AS date), {{date}})
  AND (WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 49152 DAY) AS date), {{date}}) OR WITH(selected_calendar AS STRUCT(DATE_ADD(source_date, INTERVAL 81920 DAY) AS date), {{date}})))
