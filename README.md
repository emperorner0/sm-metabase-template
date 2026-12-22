# SourceMedium Metabase Template

## Your SourceMedium dashboards, in your own Metabase.

A foundation of commerce dashboards for Metabase, built on your SourceMedium
warehouse: executive KPIs with period comparisons, every store side by side,
paid marketing and creatives, products, retention, geography and recent
orders. Every number uses SourceMedium's published metric definitions. Install
it with Codex or Claude Code, or with one command, then change any question:
the copy and the Metabase content are yours.

**[Install with an agent](#install-with-a-coding-agent)** ·
[Install by hand](#install-by-hand) ·
[Open the demo](https://metabase-demo.sourcemedium.app/?utm_source=github&utm_medium=readme&utm_campaign=sm-metabase-template)

_The demo runs on SourceMedium's demo warehouse with synthetic data. No sign-in
required. It is a preview, never your own data._

## Two ways to run it

The same foundation installs either way:

- **Your own Metabase.** You run Metabase (on your own server or Metabase
  Cloud) and install this template into it. You get full control: users,
  permissions, settings and any change to the foundation. This README covers
  this path.
- **Hosted by SourceMedium.** Metabase Dashboards is a Metabase, built on
  open-source Metabase, that SourceMedium runs for every active workspace with
  an Admin or Editor, an active store and data in its warehouse. SourceMedium
  installs this foundation, keeps it current and signs your team in with their
  SourceMedium accounts. It is managed, so Metabase administration,
  subscriptions, public links and embedding are not included, and you cannot
  install your own changes to the template there. You open it from
  **Dashboards**, and can move from it to your own Metabase later.

[Which Metabase should I use?](https://sourcemedium.com/docs/onboarding/analytics-tools/choose-metabase)
compares the two. SourceMedium is not affiliated with or endorsed by
Metabase, Inc.

## What you get

One **SourceMedium foundation dashboard** with a tab per view, and each view
again as its own dashboard. Every tab appears only when your warehouse
delivers its tables, so a missing source never hides the others.

| Tab | Questions | Source |
| --- | --- | --- |
| Today (Live) | Gross sales after discounts and orders so far today beside their pacing, then sales, advertising and sessions metrics against the comparison day, provisional until Core settles. Installed only under the conditions in [Today (Live)](#today-live) | `rpt_live_executive_summary_hourly` |
| Overview | Net revenue, signed channel contributions, the effects of order volume and revenue per order, daily or cumulative trends, and the underlying comparisons | `rpt_executive_summary_daily` |
| Business review | Revenue and deductions and new vs repeat purchases against the comparison, a business summary by day, week or month, and each store's currency, time zone and latest data date | `rpt_executive_summary_daily`, `dim_stores` |
| Performance tables | Revenue and orders, marketing efficiency, and new and repeat purchases by day, week or month, plus ad platform delivery and results by period (CPM, CPC, conversion rate) | `rpt_executive_summary_daily`, `rpt_ad_performance_daily` |
| All stores | With two or more stores: one row per store with revenue change and latest data date, never a cross-store total; a store name opens its executive summary for the same dates, channel and comparisons | `rpt_executive_summary_daily`, `dim_stores` |
| Paid marketing | Ad platform economics, a measure over time by platform, spend broken down by platform, campaign, campaign type or tactic against the comparison, and campaigns; a campaign name filters the tab and Creatives to exactly that campaign | `rpt_ad_performance_daily` |
| Creatives | Creative spend, platform ROAS, creatives running and new ones against the comparison; spend and ROAS by each creative's latest format (select one to filter the tab) and by launch week; the top creatives by a chosen sort with images, format, first spend, and spend and ROAS changes. Select a creative to inspect its current assets (up to 500), including copy, images and video links where supplied | `rpt_ad_performance_daily`, `rpt_ad_creative_assets` |
| Products | Net revenue and units against both comparisons; products or variants ranked by revenue, units, profit or refunds, or matched changes and products observed in only one period, with refund rate and cost coverage | `obt_order_lines` |
| Retention | Rate (monthly retention or second purchase) and value (gross profit LTV or revenue LTR) curves, all twelve cohorts as heat-shaded matrices, optionally for one acquisition segment. Cohorts are one acquisition sales channel (the first valid one the store has, Online DTC first, until you choose), labeled like "May 2026 · Online DTC" | `rpt_cohort_ltv_by_first_valid_purchase_attribute_no_product_filters` |
| Geography | Revenue, orders and two-letter code coverage against both comparisons, world and US state maps, countries and regions with revenue change, and a daily trend; a country, then a region, scopes the tab and Orders | `obt_orders` |
| Orders | The 500 most recently processed orders, valid ones unless you choose All orders, searchable by name, number or ID; an order opens its details and attribution evidence | `obt_orders`, `fct_order_attribution_signals` |
| Subscriptions | Opening and closing balances, starts and endings compared with the preceding period, subscriber cohorts, product cancellations, currency-specific run rate with unknown amounts counted, observed collections, and failed and scheduled charges with their totals | `rpt_subscriptions_performance_daily`, `obt_subscriptions` |
| Fulfillment | Oldest outstanding Shopify orders, remaining units and waiting time, searchable by order and filtered by status or waiting time across every outstanding order, each linking to the order in the Shopify admin, beside full backlog counts, the Shopify updates they include and observed first-shipment timing by store-local creation day | `rpt_shopify_order_fulfillment` |
| Inventory | Available units, out-of-stock positions and eligible positions; the lowest stock with on-hand, committed and incoming units, searchable by SKU or product and filtered by location (select a SKU to see it at every location); store–variant days of cover and upcoming renewal quantities against stock | `obt_inventory_positions` |
| Customer service | Opened and closed tickets (spam excluded), full backlog by age, the oldest open tickets searchable by ID or subject and filtered by waiting time, priority, team or channel, first recorded agent response, resolution time for agent-handled tickets, single-message closure share and CSAT response rate | `obt_customer_support_tickets` |
| Attribution | Primary labels on valid orders, online purchase cohorts, first, linear and last credit, order evidence and paid placements | `obt_orders`, `fct_order_attribution_signals`, `obt_purchase_journeys_with_mta_models`, `rpt_ad_attribution_performance_daily` |
| Attribution health | Valid Online DTC orders by processed date, tracking coverage, reasons for gaps with recent examples and next steps, and each order’s winning source compared with journey last touch | `obt_orders`, `obt_purchase_journeys_with_mta_models`, `fct_order_attribution_signals` |
| Model analysis | Journeys for the same order selection, narrowed by dimension and minimum distinct values. Shows first, linear and last credit, journey depth and time to purchase | `obt_orders`, `obt_purchase_journeys_with_mta_models` |
| Ad creatives | Spend, first, linear and last credit and ROAS by touch date for the 200 non-brand ads with the most spend, every other ad together, and what matches no specific ad. Order filters do not apply | `rpt_ad_attribution_performance_daily` |
| Data | Source availability per store, source freshness, the published metric catalog and the field dictionary | `sm_metadata` |

Health and Model analysis exclude repeat recurring orders by default. Choosing
Recurring includes renewals. Filter by purchase sequence, subscription, mixed
cart, survey response, referral domain or order landing page. Leave a placeholder
filter blank to include all orders, choose Only to isolate it or Exclude to remove
it. Campaign `(not set)` can overlap either source / medium. Compare counts each
order once, checking for missing journey credit before missing or conflicting
priority-1 sources. The example columns describe one order per group.

**SourceMedium start here**, a dashboard of its own, lists common questions,
such as Weekly review, Product gainers or Cohort health. Select one to open its
dashboard with the dates, comparisons, ranking or period already set; you can
change them from there. A question whose dashboard is unavailable is left out,
and Store portfolio needs two or more stores. Its lists read no table. It works
for people signed in to Metabase: Metabase does not open another dashboard from
a public link, so it is not a tab of the foundation dashboard.

On **Creatives**, select an ad to see its current copy, images and video links
where supplied. The ranking requires a creative ID. Campaign or affiliate spend
without one still counts in **Paid marketing**. In DemoCo, a platform such as
Superfiliate can therefore show spend and an empty creative ranking for the same
dates. [Explore the DemoCo Creatives dashboard](https://metabase-demo.sourcemedium.app/creatives?utm_source=github&utm_medium=readme&utm_campaign=sm-metabase-template).

Comparisons work as they do in the
[App Starter](https://github.com/source-medium/sm-app-template): **Compare with**
and **Second comparison** choose the previous period or one of three year-ago
periods. Summary order measures count only SourceMedium's valid sales channels.
[What the numbers mean](docs/metrics.md) covers the comparison rules, each tab's
populations and limits, and when a change is left blank.

Beside the dashboards, the installer adds:

- **Models** for every table in your delivered data dictionary, with its
  column descriptions and display units.
- **Metrics** for the catalog definitions Metabase can express exactly, so
  anyone can build a question in the visual editor without SQL.
- **Shared SQL snippets** generated from the same catalog. The summary, store
  and paid questions use them, so a definition change reaches every question on
  the next refresh.

## Before you start

1. **A Metabase on version 0.64 or 0.65.** [Metabase Cloud](https://www.metabase.com/cloud)
   or the free open-source edition on your own server; any edition works.
2. **A key file.** In your SourceMedium workspace, an editor or admin opens
   **Dashboards**, opens **Run it yourself**, chooses **Install the template** on
   **Your own Metabase**, presses **Create key** in its key step and downloads
   the key file from the panel that opens. It is shown once.
3. **The BigQuery connection.** Follow
   [Connect Metabase](https://sourcemedium.com/docs/onboarding/analytics-tools/connect-metabase),
   steps 1 to 3. Include every dataset name the key panel lists, separated by
   commas: the installer reads the metric catalog from the metadata dataset, and
   Attribution reads purchase journeys and paid creative performance from
   the dataset documented for each table, usually `sm_experimental`. If a
   table is missing or its dataset is ambiguous, the plan lists the affected
   questions as unavailable. Other reports remain available.
4. **Node.js 22 or later** on the computer that runs the installer.

The installer uses that existing Metabase connection. It needs a Metabase API
key, never your warehouse key, and it never changes warehouse permissions or
sends anything to SourceMedium.

## Install with a coding agent

Open Codex or Claude Code in an empty folder and paste:

```text
Install SourceMedium's Metabase foundation. Clone
https://github.com/source-medium/sm-metabase-template and follow its AGENTS.md:
"Start from scratch" for a new Metabase, or "Use existing Metabase" to add it
to mine while preserving my content. Ask only for missing inputs and private
credential-file paths, and show me the plan before changing anything.
```

**Dashboards** has the same prompts under **Run it yourself**: choose **Install
the template** on **Your own Metabase**, or **Manage** on your Metabase key. The
agent asks for your Metabase address and a private file holding a Metabase API
key, discovers the rest, and shows you a plan before it writes.

## Install by hand

```bash
git clone https://github.com/source-medium/sm-metabase-template
cd sm-metabase-template
```

1. In Metabase, create an [API key](https://www.metabase.com/docs/latest/people-and-groups/api-keys)
   allowed to run native queries on the SourceMedium connection and to manage
   content in your destination collection. Save it in a private file outside
   this folder.
2. Find the database ID (**Admin → Databases**, in the URL) and create a
   destination collection. Use its numeric ID from the URL; the root
   **Our analytics** collection is not supported.
3. Plan. Use the dataset names from **Manage → Copy dataset and project names**
   in Dashboards:

   ```bash
   node bin/sourcemedium-metabase.mjs \
     --url https://YOUR-METABASE --database-id DATABASE_ID \
     --dataset TRANSFORMED_DATASET --metadata-dataset METADATA_DATASET \
     --collection-id COLLECTION_ID --api-key-file PATH/TO/TOKEN_FILE \
     --plan foundation-plan.json
   ```

   Add `--store STORE_ID` to require one store, with that ID as the default.
   Store becomes a required, single-value text filter in dashboards and standalone
   questions; choose another store by entering its ID or clicking an All stores row.
   The All stores view continues to group each store separately. Without `--store` the dashboards
   total every store, so the plan refuses a warehouse whose stores report in
   more than one currency until you pass one. When `dim_stores.store_currency_code`
   is not synced, the plan cannot check and lists the check under `unsupported`
   instead. A warehouse with one store gets no Store filter and no All stores
   view. Retention's cutoff is the latest completed month in the reporting
   store's time zone (UTC when there is no single reporting store) and moves on
   each month; `--as-of-month YYYY-MM-01` pins one.

   Money on the dashboards and catalog metrics automatically uses the reporting
   currency's symbol and decimal places when all selectable stores share one
   recognized currency code. The plan lists it as `formatting.reportingCurrency`.
   Mixed or unknown currencies leave amounts unlabeled, including when the
   Store filter has a default. Raw model fields can contain original amounts
   and keep their existing formatting. The label follows the store setting.
   Unconverted orders, ad accounts and manual costs may still use another
   currency. Align those sources before comparing their amounts.

4. Review `foundation-plan.json`: `changes` (what it creates or updates),
   `unsupported` (each with a reason and a `kind`: `content` it left out, or a
   catalog `metric` it cannot express exactly), `retained`, `formatting`,
   `settings` (global Metabase settings it recommends but never changes) and any conflicts. Planning reads
   metadata and runs small BigQuery queries on the metric catalog and on your
   store list (currencies, how many stores, time zones); it changes nothing.
5. Apply the reviewed plan with the same options:

   ```bash
   node bin/sourcemedium-metabase.mjs ...same options... --apply foundation-plan.json
   ```

Apply rechecks the plan and refuses a stale one. It exits 2 when conflicts
remain and 1 on failure. Run plan again: an unchanged second plan confirms the
install.

### Time zone

Metabase resolves relative Date filters (Today, Last 30 days, This month) in
its own report time zone, which is the server's until an administrator sets
one, and the period questions take today from it too: a period still in
progress runs through yesterday there. Other questions use the reporting
store's time zone (UTC when there is no single reporting store). When the two
differ, the plan lists a `report-timezone` entry under `settings` with the
recommended zone. Set **Admin settings > Localization > Report timezone** to it,
then plan again. The installer reads this setting but does not change it,
because it applies to every question in the instance.

## Today (Live)

The installer adds Today (Live) when the selected warehouse's
`rpt_live_executive_summary_hourly` holds a current build for the selected
stores and every applicable Metabase query-cache policy is disabled. Existing
Core dashboards remain available without Live. After a confirmed disable (a
fresh delivery that empties the table for the selected stores), review and apply
the plan to move unchanged managed Live questions and the dashboard to Trash.
Re-enable and sync to restore them with the same IDs while they remain in
Trash. A stale or unreadable table or unverified cache settings never trigger
an archive.

The installer keeps questions used by dashboards that stay in place, including
custom layouts. It also keeps a question if it lacks permission to check which
dashboards use it. If a new reference appears during apply, the installer
stops before archiving that question. Review a fresh plan to resume.
If Live was the only tab on the unedited foundation
dashboard, that dashboard moves to Trash with Live. Otherwise the installer
removes the Live tab from the unedited dashboard and keeps the other tabs.

Live leads with gross sales after discounts and orders so far today, each
beside its pacing through the store's hours with the comparison day dashed,
as the App Starter and the iPhone app do. Below, Sales, Advertising and
Sessions list each metric's value today, its change and the comparison day
through the same hours. The number cards need one store in view (`--store`, or a warehouse with one store);
with several, the charts draw one line per store and each list row names its
store. Every formula, state and freshness rule comes from reporting_queries'
reader contract (`contracts/live-hourly-v1/readers.json`). Amounts stay per
store and currency; the availability card gives each section's state and reason.

The installer reads `/api/session/properties`, `/api/cache` and the Live
table; it does not change global cache settings. The installing Metabase
administrator must be able to read those settings. Unsupported or unreadable
policies withhold the Live dashboard with an explanation. On Pro or Enterprise
it also checks database, dashboard and question overrides. Re-run `plan` after
changing cache policy, and keep Live uncached. Set the dashboard's refresh
control to one minute while viewing it. The warehouse's Live table, not an old
installed card, governs current availability.

## Refresh, upgrade and undo

- **Refresh** after SourceMedium changes a definition: run plan and apply again
  with the same options. IDs stay stable.
- **Upgrade** to a newer template: `git pull` (or merge into your copy), then
  plan and apply. The plan lists every question that changes.
- **Review conflicts.** Everything the installer owns lives in its
  **SourceMedium foundation** collection, marked with an `SM_METABASE_V1`
  ownership line. A question you edit there is reported as a conflict, never
  overwritten; the installer never deletes content or adopts yours by name.
  Metabase can rewrite a dashboard's stored content on its own, so each apply
  records the Metabase revision the dashboard is left on: one still on that
  revision has had no edit and is updated, while an edit leaves a later revision
  and prevents a direct overwrite. For Live question archives, see
  [Today (Live)](#today-live). The record names a revision, so rotating the
  API key or installing as another user changes nothing. A dashboard installed
  before this template recorded revisions is preserved for review instead, and
  the next apply that updates it records one.
- **Undo** by archiving the SourceMedium foundation collection and its
  `SM ...` SQL snippets. Warehouse access is unaffected.

On Metabase Dashboards you run none of these: SourceMedium refreshes and
upgrades the foundation for you, and the foundation collection is view-only.
To change a question there, duplicate it into **Our dashboards** or your
personal collection and edit the copy.

## Make it yours

The foundation is two folders: [`foundation/questions.mjs`](foundation/questions.mjs)
lists every question and dashboard, and [`foundation/sql/`](foundation/sql) holds
each question's SQL. [Customize the foundation](docs/customize.md) shows how to
change a question, add one, add a tab or remove one, then check and install it.
Use **Use this template** on GitHub (or a private copy) to keep your changes.
Your changed copy installs into your own Metabase; Metabase Dashboards always
installs SourceMedium's release of this template.

## Cost and access

Every card runs a BigQuery job in your warehouse's query project; the Overview
questions bill about 10 MiB each on the demo, while product, order and cohort
questions scan more (on the demo, about 1 GB for ranked products and 0.5 GB per
retention card). Metabase runs only the open tab's cards. Keep scheduled
filter-value scans off, as the connection guide sets them.

Many questions work out their date window inside the query: the comparison
period, the latest published day or a settled cutoff. BigQuery skips date
partitions only for constant dates, so the Overview, Products, Geography, paid
campaign, Creatives and Stores questions also test each row's day against the
Date filter shifted back to every comparison a selection can have
(`foundation/sql/include/period_cover.sql`), and the questions that select
store-local days from a table laid out by UTC time test the UTC day and the day
either side (`foundation/sql/include/local_day_cover.sql`). BigQuery then reads
only the partitions near the selected dates and their comparisons. On the demo
warehouse over 28 days, Product explorer reads about 130 MB instead of 1.2 GB.
Both are plain SQL, so a question can still be built on any of them.

Some questions still read their tables' whole history, because the Date filter
cannot bound what they show: open tickets and subscriptions, failed and queued
charges, tickets closed or charges processed long after creation, subscriber
cohorts, a store's latest records (Shopify's sync time, and the data cutoff that
first-reply and shipping times run to) and a creative's first spend and latest
format. `WHOLE_HISTORY_READS` in `tests/test_installed_sql.py` lists them;
SourceMedium plans tables laid out for them. Others read only the store and day
columns of every row, to find a store's first day of data (which the Overview
comparisons check) or whether it has any record (which tells a clear queue from
a missing source). On the demo warehouse over 28 days, Creatives reads about
155 MB and Retention about 0.5 GB; once SourceMedium clusters the cohort table
by store and segment, a Retention card reads 25 to 35 MB.

BigQuery answers a repeated query from its result cache, reading and billing
nothing, until a table the query reads changes, so a cached answer is never out
of date. It never caches a query that reads the clock, so the period questions
take today from a Today filter Metabase fills in instead of `CURRENT_DATE`.
Dashboards use its default without showing it; a question opened on its own
shows it, set to Today. Worklists, cohorts, stock cover and Today (Live) still
read the clock. On the demo warehouse a repeated period question returns in
about 0.3 seconds instead of 1.6. Metabase query caching
([Metabase caching](https://www.metabase.com/docs/latest/configuring-metabase/caching))
also serves repeat views, with answers up to its cache duration old. Keep Today
(Live) uncached.

Anyone who can write SQL on the connection can read every dataset the key
reaches. Store and channel filters are navigation, not security. See
[Who can see what](https://sourcemedium.com/docs/onboarding/analytics-tools/connect-metabase#who-can-see-what)
and [Cost](https://sourcemedium.com/docs/onboarding/analytics-tools/connect-metabase#cost).

## Repository layout

| Path | What it is |
| --- | --- |
| `bin/sourcemedium-metabase.mjs` | The installer: plan and apply |
| `foundation/` | The questions, dashboards and SQL you edit |
| `src/` | The engine: catalog mapping, ownership, plan and apply |
| `contracts/dashboard-metrics-v1/` | SourceMedium's published metric definitions, which the tests hold every SQL file to |
| `docs/customize.md` | How to change what is installed |
| `docs/metrics.md` | How the dashboards count and compare |
| `tests/` | `node scripts/check.mjs` runs them; no dependencies |

## Support

See [SUPPORT.md](SUPPORT.md). Report security issues privately as described in
[SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE).
