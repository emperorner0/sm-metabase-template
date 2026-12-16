# Customize the foundation

Everything the template installs comes from two places:

- [`foundation/questions.mjs`](../foundation/questions.mjs): the questions, the
  dashboards that hold them, and how columns are titled and formatted.
- [`foundation/sql/`](../foundation/sql): one SQL file per question, named after
  its key.

Change those, run `node scripts/check.mjs`, then plan and apply as in the
[README](../README.md#install-by-hand). The plan shows each change before
anything is written.

## Change a question's SQL

Edit `foundation/sql/<key>.sql`. Keep the rules the checks enforce:

- Write the source table as `` `DATASET.table` `` with no alias and no project.
  Metabase's field filters refer to the table by that name; `DATASET` becomes
  your transformed dataset at install time. Join other tables under an alias.
- Name the filters the question takes as `{{id}}`, from the list in
  `src/filters.mjs`: field filters such as `{{date}}`, `{{channel}}`,
  `{{store}}` and `{{ad_platform}}` narrow a column of the source table; value
  filters such as `{{compare}}`, `{{grain}}` or `{{country}}` are values the SQL
  reads. A filter without a default goes inside `[[AND ...]]`, which Metabase
  drops when it is empty. A dashboard shows the filters its cards take, so
  adding `{{grain}}` to a question adds the Period filter to its dashboards.
- A question that works out periods takes today from the `{{today}}` filter,
  never from `CURRENT_DATE` or `CURRENT_TIMESTAMP`: BigQuery does not cache a
  query that reads the clock. The `periods` and `selected_period` includes
  already do this; follow `include/reporting_today.sql` if you need today
  directly. The tests enforce it.
- To read only the selected and compared days of a large partitioned table,
  wrap the source's day in `include/period_cover.sql`, as the product and
  geography questions do.
- SQL several questions share lives in `foundation/sql/include/`; a line
  `-- @include periods` stands for `include/periods.sql`. The `periods`
  include turns a `selected` CTE (`start_date`, `end_date`, `has_gaps`) into the comparison
  periods, modeled on the App Starter's rules (its header names the
  differences). Join source dates between `period_ranges.range_start` and
  `period_ranges.range_end` to honor disjoint
  date selections. Those selections omit comparisons. Take
  `selected` from the source's include (`summary_selected`, `ads_selected`,
  `orders_selected` or `order_lines_selected`), or define `published` and
  include `selected_period`, and set `dateAlias: 'selected_calendar.date'` on
  the question. Read `selected` and `periods` through joins: BigQuery cannot
  de-correlate a subquery over them.
- Bound every read of a date-partitioned table by its partition column, so a
  question reads the days it shows rather than the table's whole history.
  BigQuery skips partitions only for constant values, never for dates the same
  query computes, so test the column against the Date filter itself: join a
  table to its periods with `AND WITH(source_date AS <its day>, <include
  period_cover>)`, and read store-local days from a table laid out by UTC time
  with `local_day_cover` on the UTC day. Both stay plain SQL, so a question
  can be built on the result. BigQuery bills each read of a table by its own
  columns and bounds, but a dry run's estimate can count a table's columns over
  the widest bound among its reads, so measure a change with a real run.
  `tests/test_installed_sql.py` lists each history table's bounding columns and
  fails on a read of one that is not bounded, unless the read names only the
  store and bounding columns (a store's first day of data, or whether it has a
  record); add a new history table there. The reads the Date filter cannot bound
  are listed by question in `WHOLE_HISTORY_READS`, with why.
- On `rpt_executive_summary_daily`, wrap order measures (revenue, discounts,
  refunds, order counts, new and repeat orders) in the valid-channel test, as
  the existing files do. Spend and sessions count every row.
  The test is `IF(@valid_sales_channel, order_count, 0)` with your measure in
  place of `order_count`; the installer expands it from `VALID_SALES_CHANNELS`
  in `foundation/questions.mjs`. Clicks count every row too.
- Give every output column a unit or mark it a dimension: add new aliases to
  `outputFormats` (`currency`, `percent`, `ratio`, `count`, `number`,
  `identifier`) or `outputDimensions`, and a heading to `columnTitles`.
  Monetary columns inherit the shared reporting currency automatically. If a
  single text column mixes units by row, mark its ordinary BigQuery money
  expression with `/* @money */ FORMAT("%'.2f", column_name)`, as in
  `comparison_measures.sql`. The SQL itself displays the two-decimal fallback.

## Use a SourceMedium metric

To make an output follow the catalog definition, map its alias in the
question's `metrics`:

```js
metrics: {net_revenue: 'order_net_revenue_summary', mer: 'marketing_efficiency_ratio_summary'}
```

The output must be exactly one line ending `AS net_revenue`. At install the
installer replaces that line's expression with the catalog's shared SQL snippet,
so a later definition change reaches the question on refresh. The check compares
each mapped line with the published definition in
`contracts/dashboard-metrics-v1`, so the SQL you read is the SQL that runs.

The cumulative trend sums daily values and calculates ratios from their totals.
If a warehouse changes a metric to a nonadditive calculation such as a distinct
count, or changes MER's operands, the installer applies those same snippets to
the full date range for each point.

## Add a question

1. Add an entry to `questions` with a new `key`, a `name`, its `table`, the
   `date` column the Date filter maps to and a `description`. List any
   joined tables and the columns you read under `requires`: a missing table or
   column then makes the question unavailable instead of broken.
2. Add `foundation/sql/<key>.sql`.
3. Place it on a dashboard (next section).
4. Run `node scripts/check.mjs`, then plan and apply.

For a second visualization of the same SQL (a chart beside a table), add a
`variants` entry, as `retention_curve` and `geography_map` do. A number card
with comparisons uses `display: 'smartscalar'` with `scalar(column)`, which
reads the question's `compare_<column>` and `compare2_<column>` outputs; a
table that shows only some columns uses `showing(all, shown)`.
Number cards color a rise green; for a measure where lower is better, add
`'scalar.switch_positive_negative': true` to its settings. Metabase has no neutral
color, so a measure whose rise is neither good nor bad takes `display: 'scalar'`
with `neutralScalar(column)`, which shows the value without a comparison, as the
Ad spend card does. A table's change columns take `changeColors(...columns)` only
when higher is better: leave spend and columns that mix measures uncolored.
Comparison number cards show Metabase's normal empty state when their selected
value is undefined, such as revenue per order with no orders. Zero still displays
as zero. Tables and line charts retain null values and gaps.

## Add a tab or dashboard

Each entry in `dashboards()` is installed as its own dashboard and as a tab of
the combined foundation dashboard, in order. Add one with a new `key`, a `label`
for its tab and its cards; its filters follow from its cards' SQL. Cards sit on
Metabase's 24-column grid: `layout(key, row, col, width, height, tab, clicks)`.
`clicks` makes a column clickable: `{column: 'country', set: {country:
'country'}}` sets the Shipping country filter from the clicked row, and adding
`dashboard: 'dashboard:summary'` opens that dashboard (listed earlier) with the
filter set instead.

A filter that shapes one section, such as Trend values or Rank by, shows on that
section's card: `withFilters(layout(...), 'trend_values')`. Scope filters (Date,
Store, Channel, the comparisons, Ad platform, names) stay in the dashboard's filter
bar. A filter is the dashboard's whatever card shows it, so in the combined
dashboard one that cards on another tab also read (Period) stays in the bar.

Retention cards read the Acquisition sales channel, not the shared Channel: a
cohort belongs to the channel of its first order, a different scope. A plan from
a release before this one lists the dropped Channel mapping as a change to the
retention cards and dashboards. Your own dashboards keep the mappings you made;
remap a retention card's Channel to Acquisition sales channel there yourself.

## Starting points

**Start here** lists the `presets` in `foundation/questions.mjs`. Each has an
`id` that stays fixed like a key, the `name` and `question` the card shows, the
`dashboard` it opens and `set`, the filter values it opens with. A value is
the destination filter's own: a Metabase relative date such as `past1weeks` or
`past1months`, or a choice such as `week` or `gainers`. Presets that open the
same dashboard share one card, and each sets the same filters, so write out a
value even when it matches the default.

To add a preset for a dashboard that already has a card, add an entry. For a
new destination, add a `START` entry with that dashboard's `table` and
`requires`, then a `start(...)` card in `dashboard:start`. A card is left out
when the dashboard it opens is unavailable. Its SQL is a generated list of
values that reads no table, so it has no SQL file. Start here installs after
the dashboards it opens. `combined: false` keeps it out of the combined
dashboard: Metabase does not open another dashboard from a public link, so its
questions work only for people signed in to Metabase.

Metabase starts the previous week on the instance's first day of the week:
Sunday, unless an admin changes it under **Admin settings**, **Localization**.
Choose Monday there to match the template's Week periods and SourceMedium's
models. SourceMedium's hosted Metabase starts weeks on Monday.

## Remove something

Delete its entry (and SQL file). The next plan lists the removed object under
`retained`: the installer never deletes Metabase content. Archive it in Metabase
yourself if you no longer want it.

## Keys are identities

An installed object records its key. Renaming a key installs a new object and
retains the old one. Rename `name` instead.

## Keep your changes

Use **Use this template** on GitHub, or a private copy, so your changes are
versioned. To take a later template release, merge it into your copy: your
`foundation/` edits merge like any code change, and the next plan shows exactly
what changes in Metabase.
