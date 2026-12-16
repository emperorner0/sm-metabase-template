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
[Open the demo](https://metabase-demo.sourcemedium.app/)

_The demo runs on SourceMedium's demo warehouse with synthetic data. No sign-in
required. It is a preview, never your own data._

## Two ways to run it

<!-- "SourceMedium Dashboards" is a placeholder product name awaiting name and
attribution approval (smstack specs/26q4/metabase-scale-spec.md, section 17).
Replace it here and in the docs once approved. -->

The same foundation installs either way:

- **Your own Metabase.** You run Metabase (on your own server or Metabase
  Cloud) and install this template into it. You get full control: users,
  permissions, settings and any change to the foundation. This README covers
  this path.
- **Hosted by SourceMedium.** SourceMedium Dashboards, built on open-source
  Metabase, is a Metabase that SourceMedium runs for your workspace, rolling
  out to selected workspaces. SourceMedium installs this foundation, keeps it
  current and signs your team in with their SourceMedium accounts. It is
  managed, so Metabase administration, subscriptions, public links and
  embedding are not included, and you cannot install your own changes to the
  template there. SourceMedium sets it up for every active workspace, and
  you open it from **Dashboards**; you can move from it to your own Metabase
  later.

[Which Metabase should I use?](https://sourcemedium.com/docs/onboarding/analytics-tools/choose-metabase)
compares the two. SourceMedium is not affiliated with or endorsed by
Metabase, Inc.

## What you get

One **SourceMedium foundation dashboard** with a tab per view, and each view
again as its own dashboard. Every tab appears only when your warehouse
delivers its tables, so a missing source never hides the others.

| Tab | Questions | Source |
| --- | --- | --- |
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
| Data | Source availability per store, source freshness, the published metric catalog and the field dictionary | `sm_metadata` |

**Paid marketing** groups spend before limiting the detail table to 200 campaigns. Campaigns match by platform, account and campaign ID. Missing return or nonpositive spend in either period puts a campaign in “No comparison”. The first comparison sets the baseline. Returns use platform attribution.

**Retention** compares cohorts at month 1, 3, 6 or 9. The change in percentage points requires the previous calendar cohort at the same age. Revenue and gross profit per buyer accumulate through that month. Missing costs can overstate gross profit.

Subscription activity shows the two date spans beside their counts. The previous period immediately precedes the requested date range and has the same number of calendar days, including days without observations. The comparison uses the stores observed in the selection. The comparison stays blank if any of those stores lacks a daily observation in either span. The selected count still shows the observed total. A change from zero has no percentage. Subscription cutoffs use the row’s reporting time zone, with its store’s roster time zone as a fallback. A cutoff that cannot be determined stays unknown. First paid renewal uses the charge’s published process date for its cohort and 90-day window.

Select the store on any reporting tab to see the reporting sources it uses and their connector actions. **Data → Data availability by store** lists every source the dashboards read for each store, published or not. Sources that need data or are not published appear first. Select **Connect your subscription platform**, for example, to open that store’s sources in the Urchin customer workspace. Metabase sets up tabs from the warehouse schema at installation. Selecting another store updates source status. On the commerce dashboards, cards showing a source’s current state (open orders and tickets, stock, run rate) hide when that source has no rows for the selected stores. Cards that follow the Date filter, and every card on the combined dashboard, keep Metabase’s “No results”. Installed tabs stay in place.

Opening active subscriptions use the prior calendar close. Starts and endings can leave a residual, including pauses and returns. Recharge excludes same-day starts and cancellations from movement, while Skio includes them. Recovery inside active MRR is already counted. Recovery outside active MRR is reported separately. A blank recovery value means the provider does not support that measure.

Single-message closures include tickets closed without any agent response. First response counts agent messages marked public. Richpanel marks all messages public and Gorgias can default missing visibility to public. Response cohorts use creation day. Closure throughput uses close day.

Subscription counts use the provider’s published grain. Recharge bundle components can each count as a subscription. The run-rate table excludes identified components and reports the number excluded. The standardized subscription feed covers Recharge, Skio and Medusa. Stay AI is absent from this feed. Payment reports use Recharge charges. Cancellation reasons can be missing from a provider. A save rate requires recorded cancellation-flow entries and outcomes.

Inventory cover uses 28 completed days of store-level variant sales. Renewal demand includes the next scheduled quantity on active subscriptions within 30 days. Fulfillment backlog counts are current snapshots. Historical timing covers orders with observed shipment events and includes the observation counts. Attribution includes valid orders with missing signals and compares journey-model credit where the store has that dataset.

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
dates. [Explore the DemoCo Creatives dashboard](https://metabase-demo.sourcemedium.app/creatives).

Comparisons are modeled on the [App Starter](https://github.com/source-medium/sm-app-template):
**Compare with** and **Second comparison** choose the previous period, last year,
the same period last year or the same weekdays last year. The previous period
follows what the dates are: a single day compares with the same weekday a week
earlier, a calendar month, quarter or year (complete, or to date) with the one
before, and any other range with the same number of days just before it. Last
year, the Second comparison's default, is the same weekday last year for a single
day and the same period last year otherwise. In tables, a change is green when
it rose and red when it fell for measures where more is better; ad spend,
deductions and product rankings stay uncolored, because a rise there is neither
good nor bad on its own. Metabase number cards have no neutral color, so the Ad
spend card shows its value without a comparison. Unlike the App Starter, a
period still in progress (ending within the last two days) runs through the
latest day with data for the selected stores rather than exactly yesterday, and
a calendar week compares as any other range. A card whose source your warehouse does not
deliver is left out without hiding the rest of its tab.

Revenue drivers and channel contributions require the same stores in both
periods, each with data from the comparison's first day: before a store's
first day of data its days would count as zeros and read as growth. If store
coverage differs, Overview keeps the observed totals and leaves those changes
blank for the affected comparison. A new channel at a
store with data in both periods can still contribute. Comparison tables show
percentage changes only when the prior value is positive. Signed amounts and
differences remain visible, including refunds and ad credits.

Beside the dashboards, the installer adds:

- **Models** for every table in your delivered data dictionary, with its
  column descriptions and display units.
- **Metrics** for the catalog definitions Metabase can express exactly, so
  anyone can build a question in the visual editor without SQL.
- **Shared SQL snippets** generated from the same catalog. The summary, store
  and paid questions use them, so a definition change reaches every question on
  the next refresh.

Summary order measures (net revenue, gross revenue, discounts, refunds, order
counts, new and repeat orders) count SourceMedium's valid sales channels:
`online_dtc`, `amazon`, `retail`, `wholesale`, `tiktok_shop`, `walmart.com`,
`target.com`, `ebay`, `etsy` and `shopify_marketplace_connect_unknown_marketplace`.
Ad spend and sessions count every row. These are the same
definitions the
[App Starter](https://github.com/source-medium/sm-app-template) and SourceMedium's
AI tools use, and the Channel filter starts on every sales channel, as the App
Starter does, so the default totals match. Tables show channels and ad
platforms by name (Online DTC, Meta); filters keep the stored value. [What the numbers mean](https://sourcemedium.com/docs/onboarding/analytics-tools/connect-metabase#what-the-numbers-mean)
explains each one.

## Before you start

1. **A Metabase on version 0.64 or 0.65.** [Metabase Cloud](https://www.metabase.com/cloud)
   or the free open-source edition on your own server; any edition works.
2. **A key file.** In your SourceMedium workspace, an editor or admin opens
   **Dashboards**, opens **Bring your own tool**, chooses **Install the
   template** on **Metabase Template**, presses **Create key** in its key step and
   downloads the key file from the panel that opens. It is shown once.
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

**Dashboards** has the same prompts under **Bring your own tool**: on
**Metabase Template** behind **Install the template**, and under **Manage** on your
Metabase key. The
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

### Query cost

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

## Refresh, upgrade and undo

- **Refresh** after SourceMedium changes a definition: run plan and apply again
  with the same options. IDs stay stable.
- **Upgrade** to a newer template: `git pull` (or merge into your copy), then
  plan and apply. The plan lists every question that changes.
- **Your edits are safe.** Everything the installer owns lives in its
  **SourceMedium foundation** collection, marked with an `SM_METABASE_V1`
  ownership line. A question you edit there is reported as a conflict, never
  overwritten; the installer never deletes content or adopts yours by name.
  Metabase can rewrite a dashboard's stored content on its own, so each apply
  records the Metabase revision the dashboard is left on: one still on that
  revision has had no edit and is updated, while an edit leaves a later revision
  and is preserved. The record names a revision, not an account, so rotating the
  API key or installing as another user changes nothing. A dashboard installed
  before this template recorded revisions is preserved for review instead, and
  the next apply that updates it records one.
- **Undo** by archiving the SourceMedium foundation collection and its
  `SM ...` SQL snippets. Warehouse access is unaffected.

On SourceMedium Dashboards you run none of these: SourceMedium refreshes and
upgrades the foundation for you, and the foundation collection is view-only.
To change a question there, duplicate it into **Our dashboards** or your
personal collection and edit the copy.

## Make it yours

The foundation is two folders: [`foundation/questions.mjs`](foundation/questions.mjs)
lists every question and dashboard, and [`foundation/sql/`](foundation/sql) holds
each question's SQL. [Customize the foundation](docs/customize.md) shows how to
change a question, add one, add a tab or remove one, then check and install it.
Use **Use this template** on GitHub (or a private copy) to keep your changes.
Your changed copy installs into your own Metabase; SourceMedium Dashboards
always installs SourceMedium's release of this template.

## Cost and access

Every card runs a BigQuery job in your warehouse's query project; the Overview
questions bill about 10 MiB each on the demo, while product, order and cohort
questions scan more (on the demo, about 1 GB for ranked products and 0.5 GB per
retention card). Metabase runs only the open tab's cards. Keep scheduled
filter-value scans off, as the connection guide sets them.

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
| `tests/` | `node scripts/check.mjs` runs them; no dependencies |

## Support

See [SUPPORT.md](SUPPORT.md). Report security issues privately as described in
[SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE).

Daily backlog history starts on the first observed UTC day. Fulfillment history uses native Shopify header statuses for uncancelled, non-test orders. The current worklist also checks line eligibility. Support history uses observed open Gorgias and Richpanel tickets. A daily total stays blank if any store (or any store and help-desk pair for support) observed during the selected range is missing on that day.

### Today (Live)

The installer adds Today (Live) when the selected warehouse has current Live
status and every applicable Metabase query-cache policy is disabled. Existing
Core dashboards remain available without Live. After a confirmed disable, review
and apply the plan to move unchanged managed Live questions and the dashboard
to Trash. Re-enable and sync to restore them with the same IDs while they remain
in Trash. Edited objects and manual archives are preserved. Missing status or
unverified cache settings never trigger an archive. Live displays sales, sessions,
account-date spend, MER, and separate sales/order pacing against settled Core.
Amounts stay per store and currency; source status explains missing data.

The installer reads `/api/session/properties`, `/api/cache` and the current
`rpt_live_status`; it does not change global cache settings. The installing
Metabase administrator must be able to read those settings. Unsupported or
unreadable policies withhold the Live dashboard with an explanation. On Pro or
Enterprise it also checks database, dashboard and question overrides. Re-run
`plan` after changing cache policy, and keep Live uncached. Set the dashboard's
refresh control to one minute while viewing it. The warehouse's publication
status, not an old installed card, governs current availability.

Cache API behavior is verified against Metabase v0.65.3; rehearse your deployed
version before enabling customers. See [Metabase caching](https://www.metabase.com/docs/latest/configuring-metabase/caching).
