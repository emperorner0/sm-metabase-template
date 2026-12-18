# What the numbers mean

How the installed dashboards count, compare and leave things blank. Metric
definitions come from your warehouse's published catalog;
[What the numbers mean](https://sourcemedium.com/docs/onboarding/analytics-tools/connect-metabase#what-the-numbers-mean)
explains each one.

## Sales channels

Summary order measures (net revenue, gross revenue, discounts, refunds, order
counts, new and repeat orders) count SourceMedium's valid sales channels:
`online_dtc`, `amazon`, `retail`, `wholesale`, `tiktok_shop`, `walmart.com`,
`target.com`, `ebay`, `etsy` and `shopify_marketplace_connect_unknown_marketplace`.
Ad spend and sessions count every row. These are the same
definitions the
[App Starter](https://github.com/source-medium/sm-app-template) and SourceMedium's
AI tools use, and the Channel filter starts on every sales channel, as the App
Starter does, so the default totals match. Tables show channels and ad
platforms by name (Online DTC, Meta); filters keep the stored value.

## Comparisons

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
blank for the affected comparison. **All stores** checks the start of each
store's history separately and leaves its change blank if the comparison
starts earlier. A new channel at a store with data in both periods can still
contribute. Comparison tables show
percentage changes only when the prior value is positive. Signed amounts and
differences remain visible, including refunds and ad credits.

## Paid marketing

Paid marketing groups spend before limiting the detail table to 200 campaigns. Campaigns match by platform, account and campaign ID. Missing return or nonpositive spend in either period puts a campaign in “No comparison”. The first comparison sets the baseline. Returns use platform attribution.

## Retention

Retention compares cohorts at month 1, 3, 6 or 9. The change in percentage points requires the previous calendar cohort at the same age. Revenue and gross profit per buyer accumulate through that month. Missing costs can overstate gross profit.

## Subscriptions

Subscription activity shows the two date spans beside their counts. The previous period immediately precedes the requested date range and has the same number of calendar days, including days without observations. The comparison uses the stores observed in the selection. The comparison stays blank if any of those stores lacks a daily observation in either span. The selected count still shows the observed total. A change from zero has no percentage. Subscription cutoffs use the row’s reporting time zone, with its store’s roster time zone as a fallback. A cutoff that cannot be determined stays unknown. First paid renewal uses the charge’s published process date for its cohort and 90-day window.

Opening active subscriptions use the prior calendar close. Starts and endings can leave a residual, including pauses and returns. Recharge excludes same-day starts and cancellations from movement, while Skio includes them. Recovery inside active MRR is already counted. Recovery outside active MRR is reported separately. A blank recovery value means the provider does not support that measure.

Subscription counts use the provider’s published grain. Recharge bundle components can each count as a subscription. The run-rate table excludes identified components and reports the number excluded. The standardized subscription feed covers Recharge, Skio and Medusa. Stay AI is absent from this feed. Payment reports use Recharge charges. Cancellation reasons can be missing from a provider. A save rate requires recorded cancellation-flow entries and outcomes.

## Customer service

Single-message closures include tickets closed without any agent response. First response counts agent messages marked public. Richpanel marks all messages public and Gorgias can default missing visibility to public. Response cohorts use creation day. Closure throughput uses close day.

For customer tickets still waiting for a first reply, the median includes elapsed time through the latest ticket activity recorded for that store, so while any ticket waits the median is a lower bound that can still rise. Tickets closed without a response are left out. The share replied within 24 hours includes only tickets created at least 24 hours before that cutoff, and tickets still waiting count as late.

## Inventory, fulfillment and attribution

Inventory cover uses 28 completed days of store-level variant sales. Renewal demand includes the next scheduled quantity on active subscriptions within 30 days. Fulfillment backlog counts are current snapshots.

Shipping speed groups orders by the week they were created. For orders still waiting to ship or still in transit, the median includes elapsed time through the latest activity recorded for that store. The median can rise as those orders progress. The share shipped within 48 hours includes only orders at least 48 hours old at that cutoff.

Attribution includes valid orders with missing signals and compares journey-model credit where the store has that dataset.

## History that starts when observed

Daily backlog history starts on the first observed UTC day. Fulfillment history uses native Shopify header statuses for uncancelled, non-test orders. The current worklist also checks line eligibility. Support history uses observed open Gorgias and Richpanel tickets. A daily total stays blank if any store (or any store and help-desk pair for support) observed during the selected range is missing on that day.

## Missing sources

Select the store on any reporting tab to see the reporting sources it uses and their connector actions. **Data → Data availability by store** lists every source the dashboards read for each store, published or not. Sources that need data or are not published appear first. Select **Connect your subscription platform**, for example, to open that store’s sources in SourceMedium. Metabase sets up tabs from the warehouse schema at installation. Selecting another store updates source status. On the commerce dashboards, cards showing a source’s current state (open orders and tickets, stock, run rate) hide when that source has no rows for the selected stores. Cards that follow the Date filter, and every card on the combined dashboard, keep Metabase’s “No results”. Installed tabs stay in place.
