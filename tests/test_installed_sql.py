# /// script
# requires-python = ">=3.10"
# dependencies = ["duckdb==1.4.3", "sqlglot==28.10.1"]
# ///
"""Execute installer-generated GoogleSQL over a small, offline warehouse."""
import functools
import json
import re
import subprocess
import unittest
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import duckdb
from sqlglot import exp, parse_one
from sqlglot.optimizer.qualify import qualify

ROOT = Path(__file__).resolve().parents[1]
cards = json.loads(subprocess.check_output(["node", "tests/installed-sql.mjs"], cwd=ROOT))


@functools.cache
def zoned_cards(zone):
    """The cards an install whose reporting store keeps `zone` writes."""
    return json.loads(subprocess.check_output(["node", "tests/installed-sql.mjs", zone], cwd=ROOT))
params = {"mta_renewals": "'exclude'", "date": "date BETWEEN DATE '2020-10-12' AND DATE '2020-10-13'",
          "cohort_age": "'1'", "grain": "'day'", "compare": "'previous'", "compare2": "'last_year'"}


def sql_code(sql, start=0):
    """The index of each character of `sql` from `start` that is SQL, not a quoted string or
    identifier or a comment."""
    i = start
    while i < len(sql):
        if (quote := sql[i]) in "'\"`":
            i = sql.index(quote, i + 1)
            while sql[i - 1] == "\\":
                i = sql.index(quote, i + 1)
        elif sql.startswith("--", i):
            i = sql.find("\n", i)
            if i < 0:
                return
        else:
            yield i
        i += 1


def sub_code(pattern, replacement, sql):
    """re.sub on the SQL of `sql`, leaving string literals and comments as they are."""
    code = set(sql_code(sql))
    return re.sub(pattern, lambda match: replacement if match.start() in code else match[0], sql)


def inline_with_expressions(sql):
    """Write out GoogleSQL's WITH(name AS value, ..., result) expressions, which sqlglot and DuckDB
    lack. A binding only names its value, so the value in parentheses stands for each later use of
    the name; a one-field STRUCT binding stands for name.field."""
    while (begin := next((i for i in sql_code(sql) if sql.startswith("WITH(", i)
                          and not re.match(r"\w", sql[i - 1:i])), None)) is not None:
        parts, depth, start = [], 1, begin + len("WITH(")
        for i in sql_code(sql, start):
            if sql[i] == "(":
                depth += 1
            elif sql[i] == ")":
                depth -= 1
                if not depth:
                    break
            elif sql[i] == "," and depth == 1:
                parts.append(sql[start:i])
                start = i + 1
        parts.append(sql[start:i])
        for n, binding in enumerate(parts[:-1]):
            name, value = re.fullmatch(r"\s*(\w+)\s+AS\s+(.*?)\s*", binding, re.S).groups()
            field = re.fullmatch(r"STRUCT\((.*)\s+AS\s+(\w+)\)", value, re.S)
            use, value = (rf"(?<![\w.]){name}\.{field[2]}(?!\w)", field[1]) if field else (rf"(?<![\w.]){name}(?!\w)", value)
            parts[n + 1:] = [sub_code(use, f"({value})", part) for part in parts[n + 1:]]
        sql = sql[:begin] + f"({parts[-1]})" + sql[i + 1:]
    return sql


def metabase_today(clock=None, zone=None):
    """The day Metabase gives the Today filter: the clock's date (now without one) in its report
    time zone, which an install sets to its reporting store's `zone` (UTC without one)."""
    instant = datetime.fromisoformat(clock.replace("Z", "+00:00")) if clock else datetime.now(timezone.utc)
    return instant.astimezone(ZoneInfo(zone or "UTC")).date().isoformat()


def statement(key, *, projection_only=False, zone=None, today=None, **filters):
    card = (zoned_cards(zone) if zone else cards)[key]
    variables = params | filters
    aliases = card["aliases"]
    if "date" in aliases:
        # Metabase writes the Date filter on the card's alias; the test values write it on date.
        variables["date"] = re.sub(r"(?<![\w.])date(?![\w(])", aliases["date"], variables["date"])
    if today and "today" in aliases:
        # Metabase writes Today, a single day, as an equality on its alias.
        variables["today"] = f"{aliases['today']} = DATE '{today}'"
    def optional(block):
        names = re.findall(r"\{\{(\w+)\}\}", block[1])
        return block[1] if all(name in variables for name in names) else ""

    sql = re.sub(r"\[\[(.*?)\]\]", optional, card["query"], flags=re.S)
    def variable(tag):
        return variables.get(tag[1], "NULL") if projection_only else variables[tag[1]]

    sql = re.sub(r"\{\{(\w+)\}\}", variable, sql)
    return parse_one(inline_with_expressions(sql), read="bigquery")


# SAFE.DATE(timestamp, zone): the day in a zone BigQuery knows, else NULL.
SAFE_DATE = """
  CREATE MACRO bq_safe_date(ts, zone) AS (
    CAST(timezone(IF(zone IN (SELECT name FROM pg_timezone_names()), zone, NULL), ts) AS DATE)
  )"""


def query(db, key, *, clock=None, zone=None, **filters):
    return run(db, statement(key, zone=zone, today=metabase_today(clock, zone), **filters), clock=clock)


def run(db, tree, *, clock=None):
    """Execute a parsed GoogleSQL statement in DuckDB, with CURRENT_DATE and CURRENT_TIMESTAMP at `clock`."""
    # DuckDB starts weeks on Monday and uses printf for percent-style formats. Its ARRAY_AGG takes
    # no IGNORE NULLS or LIMIT, so the newest value with one leads a filtered, ordered list instead.
    def duckdb_syntax(node):
        if isinstance(node, exp.SafeFunc) and isinstance(node.this, exp.Date) and node.this.args.get("zone"):
            return exp.Anonymous(this="bq_safe_date", expressions=[node.this.this.copy(), node.this.args["zone"].copy()])
        if isinstance(node, exp.WeekStart) and node.this.name == "MONDAY":
            return exp.var("WEEK")
        if isinstance(node, exp.Format):
            pattern = exp.Literal.string(node.this.this.replace("'", ","))
            return exp.Anonymous(this="printf", expressions=[pattern, *node.expressions])
        if isinstance(node, exp.IgnoreNulls) and isinstance(node.this, exp.ArrayAgg) and isinstance(node.this.this, exp.Limit):
            ordered = node.this.this.this
            return exp.Filter(this=exp.ArrayAgg(this=ordered.copy()),
                              expression=exp.Where(this=ordered.this.copy().is_(exp.null()).not_()))
        if isinstance(node, exp.ArrayAgg) and isinstance(node.this, exp.Limit) and node.this.expression.name == "1":
            return exp.ArrayAgg(this=node.this.this.copy())
        # GoogleSQL's DATE_ADD and DATE_SUB return a DATE; DuckDB's date arithmetic returns a TIMESTAMP.
        if isinstance(node, (exp.DateAdd, exp.DateSub)):
            shifted = node.copy()
            shifted.set("this", node.this.transform(duckdb_syntax))
            return exp.cast(shifted, "DATE")
        return node

    if clock:
        # The clock is a UTC instant; CURRENT_DATE() is its UTC day, and CURRENT_DATE(zone) its day in
        # that zone, as in BigQuery.
        instant = lambda: exp.cast(exp.Literal.string(clock), "TIMESTAMPTZ")
        tree = tree.transform(lambda node: instant()
                              if isinstance(node, exp.CurrentTimestamp)
                              else exp.cast(exp.Literal.string(clock[:10]), "DATE")
                              if isinstance(node, exp.CurrentDate) and not node.this
                              else exp.Anonymous(this="bq_safe_date", expressions=[instant(), node.this.copy()])
                              if isinstance(node, exp.CurrentDate) else node)
    result = db.execute(tree.transform(duckdb_syntax).sql("duckdb"))
    return [dict(zip([col[0] for col in result.description], row)) for row in result.fetchall()]


class InstalledSql(unittest.TestCase):
    def setUp(self):
        self.db = duckdb.connect()
        self.addCleanup(self.db.close)
        self.db.execute(SAFE_DATE)
        self.db.execute("""
          CREATE SCHEMA tenant_sm_transformed_v2;
          CREATE TABLE tenant_sm_transformed_v2.dim_stores(sm_store_id VARCHAR, store_timezone VARCHAR);
          CREATE TABLE tenant_sm_transformed_v2.rpt_executive_summary_daily AS
          SELECT 'one' AS sm_store_id, day::date AS date, 'online_dtc' AS sm_channel, revenue::decimal(18,2) AS order_net_revenue,
            orders AS order_count, spend::decimal(18,2) AS ad_spend, orders*10 AS website_sessions,
            revenue AS order_gross_revenue, 0 AS order_discounts, revenue AS order_gross_revenue_after_discounts,
            0 AS order_refunds, revenue AS new_customer_order_net_revenue, orders AS new_customer_order_count,
            0 AS repeat_customer_order_net_revenue, 0 AS repeat_customer_order_count
          FROM (VALUES ('2020-10-12', 90, 3, 30), ('2020-10-13', 30, 1, 10),
                       ('2020-10-10', 80, 8, 10), ('2019-10-12', 240, 2, 0)) f(day,revenue,orders,spend)
        """)

    def test_store_roster_preserves_missing_activity(self):
        self.db.execute("""
          ALTER TABLE tenant_sm_transformed_v2.dim_stores ADD COLUMN store_name VARCHAR;
          ALTER TABLE tenant_sm_transformed_v2.dim_stores ADD COLUMN brand_name VARCHAR;
          ALTER TABLE tenant_sm_transformed_v2.dim_stores ADD COLUMN store_logo_url VARCHAR;
          ALTER TABLE tenant_sm_transformed_v2.dim_stores ADD COLUMN store_currency_code VARCHAR;
          INSERT INTO tenant_sm_transformed_v2.dim_stores (sm_store_id,store_currency_code) VALUES ('one','USD'),('two','USD')
        """)
        self.db.execute("""INSERT INTO tenant_sm_transformed_v2.rpt_executive_summary_daily
            (sm_store_id,date,sm_channel,order_net_revenue) VALUES ('stale','2020-10-12','online_dtc',30)""")
        stores=query(self.db, "stores")
        self.assertEqual([(row["store_id"],row["net_revenue"]) for row in stores],[("two",None),("stale",30),("one",120)])

    def test_stores_check_the_first_day_for_each_store_before_filtering_channels(self):
        self.db.execute("""
          CREATE OR REPLACE TABLE tenant_sm_transformed_v2.dim_stores AS
          SELECT sm_store_id, 'UTC' AS store_timezone, sm_store_id AS store_name, 'A' AS brand_name,
            NULL AS store_logo_url, 'USD' AS store_currency_code FROM (VALUES ('one'),('two')) stores(sm_store_id);
          INSERT INTO tenant_sm_transformed_v2.rpt_executive_summary_daily (sm_store_id,date,sm_channel,order_net_revenue)
            VALUES ('two','2020-10-11','online_dtc',40), ('two','2020-10-12','online_dtc',40), ('two','2020-10-13','online_dtc',40)
        """)
        def changes():
            return {r["store_id"]: r["net_revenue_change"] for r in query(self.db, "stores", channel="sm_channel='online_dtc'")}
        # Store two starts a day into the Oct 10-11 baseline. Never show its missing first day as 100% growth.
        self.assertEqual(changes(), {"one": 0.5, "two": None})
        self.db.execute("""INSERT INTO tenant_sm_transformed_v2.rpt_executive_summary_daily
          (sm_store_id,date,sm_channel,order_net_revenue) VALUES ('two','2020-10-10','amazon',40)""")
        self.assertEqual(changes(), {"one": 0.5, "two": 1.0})

    def test_contribution_requires_a_baseline_but_allows_a_new_channel(self):
        [off] = query(self.db, "contributions", compare="'off'")
        self.assertIsNone(off["compare_net_revenue"])
        self.assertIsNone(off["net_revenue_difference"])
        [prior] = query(self.db, "contributions")
        self.assertEqual(prior["net_revenue_difference"], 40)
        self.db.execute("UPDATE tenant_sm_transformed_v2.rpt_executive_summary_daily SET sm_channel='amazon' WHERE date=DATE '2020-10-10'")
        [new] = query(self.db, "contributions", channel="sm_channel='online_dtc'")
        self.assertEqual(new["net_revenue_difference"],120)
        self.db.execute("DELETE FROM tenant_sm_transformed_v2.rpt_executive_summary_daily WHERE date=DATE '2020-10-10'")
        self.assertIsNone(query(self.db,"contributions")[0]["net_revenue_difference"])

    def test_contributions_drop_comparison_only_channels_when_not_comparable(self):
        # Store two has sales only in the comparison period on a channel absent from the selection;
        # because store coverage is non-comparable, that channel must not appear as a $0 row.
        self.db.execute("""INSERT INTO tenant_sm_transformed_v2.rpt_executive_summary_daily
            (sm_store_id,date,sm_channel,order_net_revenue,order_count,ad_spend)
            VALUES ('two','2020-10-10','amazon',60,2,0)""")
        rows = query(self.db, "contributions")
        self.assertEqual([r["channel"] for r in rows], ["Online DTC"])
        self.assertEqual(rows[0]["period_net_revenue"], 120)
        self.assertIsNone(rows[0]["compare_net_revenue"])
        self.assertIsNone(rows[0]["net_revenue_difference"])

    def test_kpi_baselines_keep_their_own_ratios_and_do_not_invent_empty_selections(self):
        row, = query(self.db, "kpis")
        for prefix in ("", "compare_", "compare2_"):
            self.assertEqual(row[prefix+"net_revenue_per_summary_order"],
                             row[prefix+"net_revenue"] / row[prefix+"summary_orders"])
        off, = query(self.db, "kpis", compare="'off'")
        self.assertIsNone(off["compare_net_revenue"])
        self.assertIsNone(off["compare2_net_revenue"])
        self.assertEqual(query(self.db, "kpis", channel="sm_channel='missing'"), [])

    def test_store_coverage_is_independent_for_each_baseline(self):
        fact = "tenant_sm_transformed_v2.rpt_executive_summary_daily"
        self.db.execute(f"""INSERT INTO {fact} (sm_store_id,date,sm_channel,order_net_revenue,order_count,ad_spend)
            VALUES ('two','2020-10-13','online_dtc',100,10,20), ('two','2019-10-12','online_dtc',50,5,10)""")
        selected, previous, year = query(self.db, "comparison")
        self.assertEqual((selected["period_net_revenue"], previous["period_net_revenue"]), (220,80))
        self.assertIn("store coverage", previous["period"])
        for key in ("net_revenue_difference", "net_revenue_change", "volume_effect", "value_effect",
                    "summary_orders_change", "ad_spend_change", "mer_change"):
            self.assertIsNone(previous[key], key)
        kpi, = query(self.db, "kpis")
        self.assertEqual(kpi["net_revenue"], 220)
        self.assertEqual(query(self.db, "revenue_changes"), [])
        for key, field in (("deductions", "compare_amount"), ("purchase_mix", "compare_net_revenue")):
            records = query(self.db, key)
            self.assertTrue(records)
            self.assertTrue(all(r[field] is None for r in records), key)
        for mode in ("daily", "cumulative"):
            trend = query(self.db, "trend", trend_values=f"'{mode}'")
            self.assertEqual(len(trend), 2)
            self.assertTrue(all(r["compare_net_revenue"] is None for r in trend))
        for field in ("net_revenue", "summary_orders", "ad_spend", "mer", "sessions", "net_revenue_per_summary_order"):
            self.assertIsNone(kpi["compare_" + field], field)
        self.assertEqual(kpi["compare2_net_revenue"], year["period_net_revenue"])
        self.assertEqual(year["net_revenue_difference"], -70)
        self.assertEqual(year["volume_effect"] + year["value_effect"], -70)
        self.assertIsNone(query(self.db, "contributions")[0]["net_revenue_difference"])
        self.db.execute(f"UPDATE {fact} SET date = '2020-10-10' WHERE sm_store_id='two' AND date='2020-10-13'")
        self.assertIsNone(query(self.db, "comparison")[1]["net_revenue_difference"])
        self.assertIsNone(query(self.db, "contributions")[0]["net_revenue_difference"])


    def test_a_comparison_that_begins_before_a_store_has_data_is_not_comparable(self):
        # Store two begins on Oct 11, inside the previous period (Oct 10-11): it has rows on both
        # sides, but its Oct 10 would count as zero and read as growth.
        fact = "tenant_sm_transformed_v2.rpt_executive_summary_daily"
        self.db.execute(f"""INSERT INTO {fact} (sm_store_id,date,sm_channel,order_net_revenue,order_count,ad_spend)
            VALUES ('two','2020-10-11','online_dtc',40,4,5), ('two','2020-10-12','online_dtc',50,5,5)""")
        _, previous, _ = query(self.db, "comparison")
        self.assertIn("store coverage", previous["period"])
        self.assertEqual(previous["period_net_revenue"], 120)
        self.assertIsNone(previous["net_revenue_change"])
        self.assertIsNone(query(self.db, "kpis")[0]["compare_net_revenue"])
        self.assertIsNone(query(self.db, "contributions")[0]["net_revenue_difference"])
        # Data from the comparison's first day on compares as before.
        self.db.execute(f"UPDATE {fact} SET date = '2020-10-10' WHERE sm_store_id='two' AND date='2020-10-11'")
        _, previous, _ = query(self.db, "comparison")
        self.assertEqual(previous["period"], "Previous 2 days")
        self.assertEqual(previous["net_revenue_difference"], 170 - 120)
        self.assertEqual(query(self.db, "kpis")[0]["compare_net_revenue"], 120)

    def test_revenue_changes_compare_every_published_day_and_skip_unchanged_ones(self):
        # Oct 11 is published, with sales only outside the selected channel: Oct 13 compares with zero.
        fact = "tenant_sm_transformed_v2.rpt_executive_summary_daily"
        self.db.execute(f"""INSERT INTO {fact} (sm_store_id, date, sm_channel, order_net_revenue, order_count, ad_spend)
                            VALUES ('one', '2020-10-11', 'wholesale', 25, 1, 0)""")
        changes = lambda: [(r["date"].day, r["comparison_date"].day, r["net_revenue_difference"])
                           for r in query(self.db, "revenue_changes", channel="sm_channel = 'online_dtc'")]
        self.assertEqual(changes(), [(13, 11, 30), (12, 10, 10)])
        self.db.execute(f"UPDATE {fact} SET order_net_revenue = 80 WHERE date = '2020-10-12'")
        self.assertEqual(changes(), [(13, 11, 30)], "a day that did not change is not a change")

    def test_unknown_store_cannot_offset_a_missing_store(self):
        # One unidentified row must not make a store absent from the baseline look matched.
        self.db.execute("""INSERT INTO tenant_sm_transformed_v2.rpt_executive_summary_daily
            (sm_store_id, date, sm_channel, order_net_revenue, order_count, ad_spend)
            VALUES ('two','2020-10-12','online_dtc',50,2,10), (NULL,'2020-10-13','online_dtc',30,1,5)""")
        selected, previous, _ = query(self.db, "comparison")
        self.assertIsNone(query(self.db, "kpis")[0]["compare_summary_orders"])
        self.assertEqual(selected["period_net_revenue"], 200)
        self.assertIsNone(previous["net_revenue_difference"])
        self.assertIsNone(query(self.db, "contributions")[0]["net_revenue_difference"])

    def test_nonpositive_revenue_baselines_keep_amounts_without_growth_rates(self):
        fact = "tenant_sm_transformed_v2.rpt_executive_summary_daily"
        for prior in (-5, 0):
            self.db.execute(f"UPDATE {fact} SET order_net_revenue = IF(date='2020-10-13', -10, {prior})")
            daily = query(self.db, "business")[1]
            previous = query(self.db, "comparison")[1]
            self.assertEqual(daily["net_revenue_difference"], -10 - prior)
            self.assertEqual(previous["net_revenue_difference"], -10)
            self.assertIsNone(daily["net_revenue_change"])
            self.assertIsNone(previous["net_revenue_change"])
            self.assertIsNone(previous["mer_change"])

    def test_nonpositive_spend_keeps_credits_without_growth_rates(self):
        self.db.execute("UPDATE tenant_sm_transformed_v2.rpt_executive_summary_daily SET ad_spend = -5")
        selected, previous, _ = query(self.db, "comparison")
        self.assertEqual((selected["period_ad_spend"], previous["period_ad_spend"]), (-10, -5))
        self.assertIsNone(previous["ad_spend_change"])

    def test_total_first_then_newest(self):
        rows = query(self.db, "business")
        self.assertEqual([r["net_revenue_difference"] for r in rows], [None,-60,None])
        self.assertEqual([(row["period"], row["net_revenue"]) for row in rows],
                         [("Selected period total", 120), ("2020-10-13", 30), ("2020-10-12", 90)])

        # An edge period is partial by the selected dates, not by which days have rows.
        october = {"grain": "'month'", "date": "date BETWEEN DATE '2020-10-01' AND DATE '2020-10-31'"}
        self.assertEqual([r["period"] for r in query(self.db, "business", **october)], ["Selected period total", "2020-10"])
        self.assertEqual(query(self.db, "business", clock="2020-10-14T12:00:00Z", **october)[1]["period"], "2020-10 (partial)")

        week = query(self.db, "business", grain="'week'")
        self.assertEqual([(r["period"], r["net_revenue"]) for r in week],
                         [("Selected period total", 120), ("Week of 2020-10-12 (partial)", 120)])


    def test_business_counts_whole_days_and_the_repeat_share_of_new_and_repeat_revenue(self):
        fact = "tenant_sm_transformed_v2.rpt_executive_summary_daily"
        # New and repeat revenue net a refund on the order's day, net revenue on the refund's: the share is
        # of their own sum, 20 of 90 + 20, not of net revenue's 120.
        self.db.execute(f"""UPDATE {fact} SET new_customer_order_net_revenue = 60, repeat_customer_order_net_revenue = 20
                            WHERE date = DATE '2020-10-12'""")
        self.assertAlmostEqual(query(self.db, "business")[0]["repeat_share_of_revenue"], 20 / 110)
        # A period in progress counts whole days: today's partial row stays out of every period.
        self.db.execute(f"""INSERT INTO {fact} (sm_store_id, date, sm_channel, order_net_revenue, order_count, ad_spend)
                            VALUES ('one', '2020-10-14', 'online_dtc', 40, 1, 0)""")
        rows = query(self.db, "business", clock="2020-10-14T12:00:00Z", date="date >= DATE '2020-10-11'")
        self.assertEqual([(r["period"], r["net_revenue"]) for r in rows],
                         [("Selected period total", 120), ("2020-10-13", 30), ("2020-10-12", 90)])

    def test_platform_period_total_first(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_ad_performance_daily AS
          SELECT date, ad_spend, website_sessions AS ad_impressions, order_count AS ad_clicks,
            order_count AS ad_platform_reported_conversions, order_net_revenue AS ad_platform_reported_revenue
          FROM tenant_sm_transformed_v2.rpt_executive_summary_daily
        """)
        rows = query(self.db, "platform_periods")
        self.assertEqual([(r["period"], r["ad_spend"]) for r in rows],
                         [("Selected period total", 40), ("2020-10-13", 10), ("2020-10-12", 30)])


    def test_platform_periods_follow_the_campaign_filters_and_count_whole_days(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_ad_performance_daily AS
          SELECT 'one' AS sm_store_id, day::date AS date, 'meta' AS source_system, campaign AS ad_campaign_name,
            campaign AS ad_campaign_id, 'set' AS ad_group_id, 'ad' AS ad_id, spend AS ad_spend, 100 AS ad_impressions,
            10 AS ad_clicks, 1 AS ad_platform_reported_conversions, spend * 2 AS ad_platform_reported_revenue
          FROM (VALUES ('2020-10-12', 'kept', 10), ('2020-10-12', 'other', 5), ('2020-10-13', 'kept', 20),
                       ('2020-10-14', 'kept', 40)) t(day, campaign, spend)
        """)
        rows = query(self.db, "platform_periods", clock="2020-10-14T12:00:00Z", date="date >= DATE '2020-10-11'",
                     campaign="ad_campaign_name = 'kept'")
        self.assertEqual([(r["period"], r["ad_spend"]) for r in rows],
                         [("Selected period total", 30), ("2020-10-13", 20), ("2020-10-12", 10)])
        for name, value in (("campaign_id", "ad_campaign_id = 'kept'"), ("ad_set", "ad_group_id = 'none'"),
                            ("ad", "ad_id = 'none'")):
            total = query(self.db, "platform_periods", **{name: value})
            self.assertEqual(total[0]["ad_spend"] if total else None, 30 if name == "campaign_id" else None, name)


    def test_paid_trend_counts_whole_days(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_ad_performance_daily AS
          SELECT 'one' AS sm_store_id, day::date AS date, 'meta' AS source_system, spend AS ad_spend, 100 AS ad_impressions,
            10 AS ad_clicks, 1 AS ad_platform_reported_conversions, 0 AS ad_platform_reported_revenue
          FROM (VALUES ('2020-10-12', 10), ('2020-10-13', 20), ('2020-10-14', 40)) t(day, spend)
        """)
        # Mid-day on Oct 14, a period to date ends on Oct 13: today's partial spend is left out.
        rows = query(self.db, "paid_trend", clock="2020-10-14T12:00:00Z", date="date >= DATE '2020-10-11'", paid_metric="'spend'")
        self.assertEqual([(r["period"], r["value"]) for r in rows], [(date(2020, 10, 12), 10), (date(2020, 10, 13), 20)])
        # A week the dates only partly cover keeps its date on the axis and holds only the selected days.
        week = query(self.db, "paid_trend", grain="'week'", date="date BETWEEN DATE '2020-10-13' AND DATE '2020-10-14'",
                     paid_metric="'spend'")
        self.assertEqual([(r["period"], r["value"]) for r in week], [(date(2020, 10, 12), 60)])

    def test_balance_is_not_a_purchase_population(self):
        self.db.execute("""
          UPDATE tenant_sm_transformed_v2.rpt_executive_summary_daily
          SET new_customer_order_net_revenue=110, new_customer_order_count=2 WHERE date=DATE '2020-10-12'
        """)
        first, _, balance = query(self.db, "purchase_mix")
        self.assertAlmostEqual(first["net_revenue_per_order"], 140/3)
        self.assertEqual((balance["net_revenue"], balance["summary_orders"]), (-20, 1))
        self.assertIsNone(balance["net_revenue_per_order"])

    def test_period_values_and_changes(self):
        rows = query(self.db, "comparison")
        self.assertEqual((rows[1]["net_revenue_difference"],rows[1]["volume_effect"],rows[1]["value_effect"]), (40,-40,80))
        self.assertEqual(query(self.db,"purchase_mix")[-1]["net_revenue"],0)
        self.assertEqual([row["period"] for row in rows], ["Selected period", "Previous 2 days", "Same period last year"])
        for measure, values, changes in [
            ("net_revenue", [120, 80, 240], [None, .5, -.5]),
            ("summary_orders", [4, 8, 2], [None, -.5, 1]),
            ("ad_spend", [40, 10, 0], [None, 3, None]),
            ("mer", [3, 8, None], [None, -.625, None]),
        ]:
            self.assertEqual([row["period_" + measure] for row in rows], values)
            self.assertEqual([row[measure + "_change"] for row in rows], changes)

    def test_dashboard_comparison_preserves_each_measure_and_baseline(self):
        rows = query(self.db, "comparison_measures")
        expected = [
            ("Net revenue", ["$120.00", "$80.00", "$240.00"], [None, .5, -.5]),
            ("Orders", ["4", "8", "2"], [None, -.5, 1]),
            ("Ad spend", ["$40.00", "$10.00", "$0.00"], [None, 3, None]),
            ("MER", ["3.00", "8.00", None], [None, -.625, None]),
        ]
        periods = ["Selected period", "Previous 2 days", "Same period last year"]
        self.assertEqual([(r["measure_period"], r["display_value"], r["value_change"]) for r in rows], [
            (f"{measure} · {period}", value, change)
            for measure, values, changes in expected for period, value, change in zip(periods, values, changes)
        ])

    def test_periods_use_the_requested_dates_and_end_one_in_progress_on_the_latest_published_day(self):
        # A filter with rows on fewer days, or a requested day without rows, keeps the requested period;
        # only a period still in progress ends on the source's latest published day for the selected stores.
        self.db.execute("""INSERT INTO tenant_sm_transformed_v2.rpt_executive_summary_daily (sm_store_id, date, sm_channel, order_net_revenue, order_count, ad_spend)
                           VALUES ('one', DATE '2020-10-12', 'wholesale', 50, 1, 0)""")
        def periods(clock=None, **filters):
            day = lambda value: None if value is None else str(value)[:10]
            return [(r["period"], day(r["start_date"]), day(r["end_date"]), r["period_net_revenue"])
                    for r in query(self.db, "comparison", clock=clock, **filters)][:2]

        self.assertEqual(periods(channel="sm_channel = 'wholesale'"),
                         [("Selected period", "2020-10-12", "2020-10-13", 50), ("Previous 2 days", "2020-10-10", "2020-10-11", None)])
        later = "date BETWEEN DATE '2020-10-11' AND DATE '2020-10-20'"
        self.assertEqual(periods(date=later),
                         [("Selected period", "2020-10-11", "2020-10-20", 170), ("Previous 10 days", "2020-10-01", "2020-10-10", 80)])
        self.assertEqual(periods(clock="2020-10-14T12:00:00Z", date=later),
                         [("Selected period", "2020-10-11", "2020-10-13", 170), ("Previous 3 days", "2020-10-08", "2020-10-10", 80)])
        self.assertEqual(periods(date="date >= DATE '2020-10-11'")[0], ("Selected period", "2020-10-11", "2020-10-13", 170))
        self.assertEqual(periods(clock="2020-10-14T12:00:00Z", date="date BETWEEN DATE '2020-10-01' AND DATE '2020-10-31'")[1][:3],
                         ("Previous month to date", "2020-09-01", "2020-09-13"))
        self.assertEqual(periods(date="date BETWEEN DATE '2020-10-14' AND DATE '2020-10-20'"), [("Selected period", None, None, None)])
        same = query(self.db, "comparison", compare="'last_year'", compare2="'last_year'")
        self.assertEqual([r["period"] for r in same], ["Selected period", "Same period last year"], "a repeated comparison shows once")

    def test_a_period_in_progress_leaves_out_today_unless_it_starts_today(self):
        # Today's rows are a partial day: a period to date ends yesterday so its comparison holds whole
        # days, and only a period starting today shows today so far.
        self.db.execute("""INSERT INTO tenant_sm_transformed_v2.rpt_executive_summary_daily (sm_store_id, date, sm_channel, order_net_revenue, order_count, ad_spend)
                           VALUES ('one', DATE '2020-10-14', 'online_dtc', 40, 1, 0)""")
        def selected(date):
            row = query(self.db, "comparison", clock="2020-10-14T12:00:00Z", date=date)[0]
            return str(row["start_date"])[:10], str(row["end_date"])[:10], row["period_net_revenue"]

        self.assertEqual(selected("date BETWEEN DATE '2020-10-11' AND DATE '2020-10-20'"), ("2020-10-11", "2020-10-13", 120))
        self.assertEqual(selected("date >= DATE '2020-10-11'"), ("2020-10-11", "2020-10-13", 120))
        self.assertEqual(selected("date BETWEEN DATE '2020-10-14' AND DATE '2020-10-20'"), ("2020-10-14", "2020-10-14", 40))


    def test_a_period_in_progress_ends_on_whole_days_in_the_reporting_zone(self):
        # 05:00 UTC on Oct 14 is still Oct 13 in Los Angeles, so there the period to date ends on Oct 12.
        def selected(zone=None):
            row = query(self.db, "comparison", clock="2020-10-14T05:00:00Z", zone=zone,
                        date="date BETWEEN DATE '2020-10-11' AND DATE '2020-10-20'")[0]
            return str(row["start_date"])[:10], str(row["end_date"])[:10], row["period_net_revenue"]

        self.assertEqual(selected(), ("2020-10-11", "2020-10-13", 120))
        self.assertEqual(selected("America/Los_Angeles"), ("2020-10-11", "2020-10-12", 90))
        # 20:00 UTC on Oct 14 is Oct 15 in Tokyo, where October 1-12 ended three days ago: a closed range,
        # not a month to date.
        def previous(zone=None):
            row = query(self.db, "comparison", clock="2020-10-14T20:00:00Z", zone=zone,
                        date="date BETWEEN DATE '2020-10-01' AND DATE '2020-10-12'")[1]
            return row["period"], str(row["start_date"])[:10], str(row["end_date"])[:10]

        self.assertEqual(previous(), ("Previous month to date", "2020-09-01", "2020-09-12"))
        self.assertEqual(previous("Asia/Tokyo"), ("Previous 12 days", "2020-09-19", "2020-09-30"))

    def test_a_whole_month_compares_with_that_whole_month_last_year(self):
        self.db.execute("""INSERT INTO tenant_sm_transformed_v2.rpt_executive_summary_daily (sm_store_id, date, sm_channel, order_net_revenue, order_count, ad_spend)
                           VALUES ('one', DATE '2021-02-10', 'online_dtc', 10, 1, 0)""")
        def periods(compare):
            rows = query(self.db, "comparison", compare=compare, compare2="'previous'",
                         date="date BETWEEN DATE '2021-02-01' AND DATE '2021-02-28'")
            return (rows[1]["period"], str(rows[1]["start_date"])[:10], str(rows[1]["end_date"])[:10])

        # February 2021 compares with all of February 2020, leap day included.
        self.assertEqual(periods("'last_year'"), ("Same period last year", "2020-02-01", "2020-02-29"))
        self.assertEqual(periods("'year'"), ("Same period last year", "2020-02-01", "2020-02-29"))

    def test_disjoint_dates_match_across_totals_and_trends(self):
        dates = "selected_calendar.date IN (DATE '2020-10-10', DATE '2020-10-14')"
        kpi, = query(self.db, "kpis", date=dates)
        self.assertEqual(kpi["net_revenue"], 80)
        self.assertIsNone(kpi["compare_net_revenue"])
        self.assertIsNone(kpi["compare2_net_revenue"])
        self.assertEqual(query(self.db, "business", date=dates)[0]["net_revenue"], 80)
        daily = query(self.db, "trend", date=dates, trend_values="'daily'")
        cumulative = query(self.db, "trend", date=dates, trend_values="'cumulative'")
        self.assertEqual([(str(r["date"])[:10], r["net_revenue"]) for r in daily], [("2020-10-10", 80)])
        self.assertEqual([(str(r["date"])[:10], r["net_revenue"]) for r in cumulative],
                         [("2020-10-10", 80), ("2020-10-14", 80)])

    def test_running_trend_preserves_missing_days_ratios_and_comparison_offsets(self):
        table = "tenant_sm_transformed_v2.rpt_executive_summary_daily"
        self.db.execute(f"""
          DELETE FROM {table};
          INSERT INTO {table} (date, sm_channel, order_net_revenue, order_count, ad_spend, website_sessions)
          VALUES ('2020-10-01','online_dtc',0,0,0,0),
                 ('2020-10-08','online_dtc',20,2,10,3),
                 ('2020-10-12','online_dtc',NULL,NULL,NULL,NULL),
                 ('2020-10-14','online_dtc',90,2,30,4),
                 ('2020-10-14','excluded',1000,90,15,20),
                 ('2020-10-15','online_dtc',30,4,0,2)
        """)
        # Oct 1: the store's data begins before the previous period (Oct 5-10), so it compares.
        dates = "selected_calendar.date BETWEEN DATE '2020-10-11' AND DATE '2020-10-16'"
        # Unknown store IDs cannot establish a match even when both periods contain data.
        unidentified = query(self.db, "trend", date=dates, trend_values="'daily'")
        self.assertEqual([r["compare_net_revenue"] for r in unidentified], [None, None, None])
        self.db.execute(f"UPDATE {table} SET sm_store_id='one'")
        daily = query(self.db, "trend", date=dates, trend_values="'daily'")
        self.assertEqual([(r["date"].day, r["net_revenue"], r["mer"]) for r in daily],
                         [(12, None, None), (14, 90, 2), (15, 30, None)])
        self.assertEqual([r["compare_net_revenue"] for r in daily], [None, 20, None])
        cumulative = query(self.db, "trend", date=dates, trend_values="'cumulative'")
        self.assertEqual([r["date"].day for r in cumulative], [12, 13, 14, 15, 16])
        self.assertEqual([r["net_revenue"] for r in cumulative], [None, None, 90, 120, 120])
        self.assertEqual([r["net_revenue_per_summary_order"] for r in cumulative], [None, None, 45, 20, 20])
        self.assertEqual([r["sessions"] for r in cumulative], [None, None, 24, 26, 26])
        self.assertAlmostEqual(cumulative[-1]["mer"], 120 / 45)
        self.assertEqual([r["compare_net_revenue"] for r in cumulative], [None, None, 20, 20, 20])
        self.assertEqual(cumulative[-1]["compare_mer"], 2)


    def test_cumulative_comparison_ends_on_its_whole_period_total(self):
        table = "tenant_sm_transformed_v2.rpt_executive_summary_daily"
        self.db.execute(f"""
          DELETE FROM {table};
          INSERT INTO {table} (sm_store_id, date, sm_channel, order_net_revenue, order_count, ad_spend, website_sessions)
          VALUES ('one','2020-08-31','online_dtc',0,0,0,0),
                 ('one','2020-09-30','online_dtc',5,1,0,1), ('one','2020-10-01','online_dtc',10,1,0,1),
                 ('one','2020-10-31','online_dtc',50,1,0,1), ('one','2020-11-01','online_dtc',20,1,0,1),
                 ('one','2020-11-30','online_dtc',30,1,0,1)
        """)
        # Aug 31: the store's data begins before every comparison here, so each one compares.
        def trend(month, values):
            return query(self.db, "trend", date=f"selected_calendar.date BETWEEN DATE '{month}-01' AND LAST_DAY(DATE '{month}-01')",
                         trend_values=f"'{values}'")
        # November's 30 days against October's 31: the last point compares the whole of October, as the summary does.
        november = trend("2020-11", "cumulative")
        self.assertEqual([(r["net_revenue"], r["compare_net_revenue"]) for r in november[-2:]], [(20, 10), (50, 60)])
        # October's 31 days against September's 30: September's total holds through October's last day.
        october = trend("2020-10", "cumulative")
        self.assertEqual((october[-1]["net_revenue"], october[-1]["compare_net_revenue"]), (60, 5))
        # Daily values compare day for day: October 31 has no September day.
        self.assertEqual([(r["date"].day, r["compare_net_revenue"]) for r in trend("2020-10", "daily")], [(1, None), (31, None)])

    def test_negative_and_missing_money_in_the_mixed_unit_card(self):
        self.db.execute("UPDATE tenant_sm_transformed_v2.rpt_executive_summary_daily SET order_net_revenue = -1234.56 WHERE date = '2020-10-13'")
        self.db.execute("DELETE FROM tenant_sm_transformed_v2.rpt_executive_summary_daily WHERE year(date) = 2019")
        rows = query(self.db, "comparison_measures")
        self.assertEqual(rows[0]["display_value"], "-$1,144.56")
        self.assertIsNone(rows[2]["display_value"])

    def test_missing_baseline(self):
        self.db.execute("DELETE FROM tenant_sm_transformed_v2.rpt_executive_summary_daily WHERE year(date) = 2019")
        baseline = query(self.db, "comparison")[-1]
        self.assertEqual(baseline["period"], "Same period last year")
        self.assertIsNone(baseline["period_net_revenue"])
        self.assertIsNone(baseline["net_revenue_change"])

    def test_campaign_review_and_spend_outside_creative_coverage(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_ad_performance_daily AS
          SELECT day::date AS date, 'meta_ads' AS source_system, 'a' AS ad_account_id, 'store' AS sm_store_id,
            campaign AS ad_campaign_id,campaign AS ad_campaign_name,creative AS ad_creative_id,spend AS ad_spend,
            revenue AS ad_platform_reported_revenue,1 AS ad_platform_reported_conversions,3 AS ad_clicks,10 AS ad_impressions
          FROM (VALUES ('2020-10-10','check','x',5,20), ('2020-10-12','check','x',10,25),
                       ('2020-10-12','new',NULL,30,100)) t(day,campaign,creative,spend,revenue)
        """)
        campaigns=query(self.db,"paid_campaign")
        self.assertEqual((campaigns[0]["review"],campaigns[0]["roas_difference"]),("Spend up, return down",-1.5))
        self.assertIsNone(campaigns[1]["roas_difference"])
        self.assertEqual(query(self.db,"paid_campaign",compare="'off'")[0]["review"],"No comparison")
        movement = query(self.db, "paid_movement")
        self.assertEqual([(r["review"], r["movement_spend"], r["campaign_count"]) for r in movement],
                         [("No comparison",30,1),("Spend up, return down",10,1)])
        self.assertEqual(query(self.db,"paid_movement",compare="'off'")[0]["movement_spend"],40)
        coverage=query(self.db,"creative_coverage")[0]
        self.assertEqual((coverage["linked_share"],coverage["unlinked_spend"]),(.25,30))

        self.db.execute("UPDATE tenant_sm_transformed_v2.rpt_ad_performance_daily SET source_system='google_ads' WHERE ad_creative_id IS NULL")
        self.assertEqual([(r["ad_platform"], r["linked_share"]) for r in query(self.db, "creative_coverage")],
                         [("All platforms", .25), ("Google", 0), ("Meta", 1)])
        self.db.execute("UPDATE tenant_sm_transformed_v2.rpt_ad_performance_daily SET source_system='meta_ads'")

        # A credit in the baseline is not positive delivery, even with reported revenue.
        self.db.execute("UPDATE tenant_sm_transformed_v2.rpt_ad_performance_daily SET ad_spend=-5 WHERE date='2020-10-10'")
        for row in query(self.db, "paid_campaign"):
            self.assertEqual(row["review"], "No comparison")
            self.assertIsNone(row["roas_difference"])
            self.assertIsNone(row["ad_spend_difference"])

        self.db.execute("UPDATE tenant_sm_transformed_v2.rpt_ad_performance_daily SET ad_spend=-5 WHERE ad_creative_id IS NULL")
        for row in query(self.db, "creative_coverage"):
            self.assertEqual((row["ad_spend"], row["unlinked_spend"]), (5, -5))
            self.assertIsNone(row["linked_share"], "a credit must not imply 200% creative coverage")

    def test_spend_groups_include_campaigns_beyond_the_detail_limit(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_ad_performance_daily AS
          SELECT day::date AS date, 'meta_ads' AS source_system, 'a' AS ad_account_id, 'store' AS sm_store_id,
            i::varchar AS ad_campaign_id,'shared' AS ad_campaign_name,spend AS ad_spend,
            'prospecting' AS ad_campaign_type, 'search' AS ad_campaign_tactic,
            revenue AS ad_platform_reported_revenue,1 AS ad_platform_reported_conversions,3 AS ad_clicks,10 AS ad_impressions
          FROM (VALUES ('2020-10-10',5,20), ('2020-10-12',10,25)) t(day,spend,revenue)
          CROSS JOIN range(201) AS ids(i)
        """)
        self.assertEqual(len(query(self.db,"paid_campaign")),200)
        campaign_rows = query(self.db, "paid_breakdown", breakdown="'campaign'")
        self.assertEqual(len({x["name"] for x in campaign_rows}), 10)
        self.assertTrue(all(x["name"].startswith("shared · meta_ads / ") for x in campaign_rows))
        [group] = query(self.db,"paid_movement")
        self.assertEqual((group["review"],group["campaign_count"],group["movement_spend"]),("Spend up, return down",201,2010))

    def test_launch_in_an_unselected_gap_is_already_running(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_ad_performance_daily AS
          SELECT day::date AS date, 'meta_ads' AS source_system, 'video' AS ad_creative_format,
            creative AS ad_creative_id, spend AS ad_spend, 0 AS ad_platform_reported_revenue,
            3 AS ad_clicks, 10 AS ad_impressions
          FROM (VALUES ('2020-10-10', 'early', 5), ('2020-10-12', 'gap', 30),
                       ('2020-10-14', 'gap', 20)) f(day, creative, spend)
        """)
        dates = "selected_calendar.date IN (DATE '2020-10-10', DATE '2020-10-14')"
        total, = query(self.db, "creative_totals", date=dates)
        self.assertEqual((total["creatives"], total["new_creatives"], total["ad_spend"]), (2, 1, 25))
        cohorts = query(self.db, "creative_launches", date=dates)
        self.assertEqual([(r["launched"], r["ad_spend"]) for r in cohorts],
                         [("Week of Oct 5, 2020", 5), ("First spend outside selected dates", 20)])

    def test_new_creatives_require_spend_in_the_selected_campaign(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_ad_performance_daily AS
          SELECT DATE '2020-10-12' AS date, 'meta_ads' AS source_system, 'video' AS ad_creative_format,
            creative AS ad_creative_id, campaign AS ad_campaign_id, spend AS ad_spend, 0 AS ad_platform_reported_revenue
          FROM (VALUES ('shared', 'selected', 0), ('shared', 'another', 100),
                       ('launched', 'selected', 50)) f(creative, campaign, spend)
        """)
        row, = query(self.db, "creative_totals", campaign="ad_campaign_id = 'selected'")
        self.assertEqual((row["creatives"], row["new_creatives"]), (1, 1))

    def create_creative_delivery(self):
        # One Meta creative under both platform keys, with a null row, a video row, and a newer whitespace-only
        # row that must not shadow the video format, plus an all-whitespace creative that resolves to (none).
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_ad_performance_daily AS
          SELECT day::date AS date, platform AS source_system, format AS ad_creative_format, creative AS ad_creative_id,
            'campaign' AS ad_campaign_id, 'Campaign' AS ad_campaign_name,
            'Prospecting' AS ad_campaign_type, 'Search' AS ad_campaign_tactic,
            spend AS ad_spend, 0 AS ad_platform_reported_revenue,
            0 AS ad_platform_reported_conversions, 10 AS ad_clicks, 100 AS ad_impressions,
            NULL::varchar AS ad_creative_title, creative AS ad_creative_name, NULL::varchar AS ad_creative_body,
            NULL::varchar AS ad_creative_call_to_action_type, 'http://cdn.example/a.png' AS ad_creative_image_url,
            'https://cdn.example/a.png' AS ad_creative_thumbnail_url, 'javascript:alert(1)' AS ad_creative_post_url,
            'https://facebook.example/ad' AS ad_creative_facebook_url, NULL::varchar AS ad_creative_instagram_url
          FROM (VALUES ('2020-10-12', 'meta_ads', NULL, 'split', 60), ('2020-10-12', 'facebook_ads', 'video', 'split', 40),
                       ('2020-10-13', 'meta_ads', '   ', 'split', 0),
                       ('2020-10-13', 'meta_ads', 'image', 'still', 10),
                       ('2020-10-13', 'meta_ads', '   ', 'blank', 5)) f(day, platform, format, creative, spend)
        """)

    def test_ad_changes_keep_amounts_but_require_positive_baselines_for_percentages(self):
        self.create_creative_delivery()
        fact = "tenant_sm_transformed_v2.rpt_ad_performance_daily"
        self.db.execute(f"""INSERT INTO {fact}
            SELECT * REPLACE (DATE '2020-10-10' AS date, 5 AS ad_spend, 10 AS ad_platform_reported_revenue)
            FROM {fact} WHERE ad_creative_id = 'still'""")
        for prior in (5, -5):
            self.db.execute(f"UPDATE {fact} SET ad_spend = {prior} WHERE date='2020-10-10'")
            creative, = query(self.db, "creatives", creative_sort="'spend'", min_spend="0",
                              min_conversions="0", creative_format="'Image'")
            image = next(row for row in query(self.db, "creative_formats") if row["creative_format"] == "Image")
            for row in (creative, image):
                self.assertEqual((row["ad_spend"], row["compare_ad_spend"], row["compare_platform_roas"]), (10, prior, 10 / prior))
                self.assertEqual(row["ad_spend_change"], 1 if prior > 0 else None)
                self.assertEqual(row["platform_roas_change"], -1 if prior > 0 else None)
            campaigns = query(self.db, "paid_breakdown", breakdown="'campaign'")
            campaign, = [row for row in campaigns if row["compare_ad_spend"] is not None]
            self.assertEqual(campaign["ad_spend_difference"], 75 - prior)
            self.assertEqual(campaign["ad_spend_change"], 14 if prior > 0 else None)

    def test_a_creative_counts_once_in_its_latest_format(self):
        self.create_creative_delivery()
        formats = query(self.db, "creative_formats")
        self.assertEqual([(r["creative_format"], r["ad_spend"], r["creatives"]) for r in formats],
                         [("Video", 100, 1), ("Image", 10, 1), ("(none)", 5, 1)])
        video = {"creative_format": "'Video'"}
        totals, = query(self.db, "creative_totals", **video)
        self.assertEqual((totals["ad_spend"], totals["creatives"]), (100, 1))
        self.assertEqual(sum(r["ad_spend"] for r in query(self.db, "creative_launches", **video)), 100)
        ranked, = query(self.db, "creatives", creative_sort="'spend'", min_spend="0", min_conversions="0", **video)
        self.assertEqual((ranked["ad_platform"], ranked["creative_format"], ranked["ad_spend"]), ("Meta", "Video", 100))
        self.assertEqual((ranked["image_url"], ranked["ad_url"]), ("https://cdn.example/a.png", "https://facebook.example/ad"))
        blank, = query(self.db, "creatives", creative_sort="'spend'", min_spend="0", min_conversions="0", creative_format="'(none)'")
        self.assertEqual((blank["creative_id"], blank["creative_format"], blank["ad_spend"]), ("blank", "(none)", 5))

    def test_campaign_filters_spend_but_does_not_change_a_creatives_format(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_ad_performance_daily AS
          SELECT day::date AS date, 'meta_ads' AS source_system, format AS ad_creative_format,
            'shared' AS ad_creative_id, campaign AS ad_campaign_id, spend AS ad_spend,
            0 AS ad_platform_reported_revenue, 0 AS ad_platform_reported_conversions,
            10 AS ad_clicks, 100 AS ad_impressions
          FROM (VALUES ('2020-10-10', 'selected', 'image', 30),
                       ('2020-10-12', 'selected', 'image', 100),
                       ('2020-10-13', 'other', 'video', 1)) f(day, campaign, format, spend)
        """)
        row, = query(self.db, "creative_formats", campaign="ad_campaign_id = 'selected'")
        self.assertEqual((row["creative_format"], row["ad_spend"], row["compare_ad_spend"]), ("Video", 100, 30))

    def test_an_asset_shows_once_however_many_ads_carry_it(self):
        # Meta creative 'shared' runs in three ads with the same image and headline; one ad reports
        # another status. A Google asset group's asset belongs to no ad.
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_ad_creative_assets AS
          SELECT 'store-1' AS sm_store_id, platform AS source_system, creative AS ad_creative_id, ad AS ad_id,
            'campaign' AS ad_campaign_id, role AS asset_role, text AS asset_text, image AS asset_image_url,
            NULL::varchar AS asset_video_url, NULL::varchar AS asset_video_id, NULL::varchar AS asset_id,
            NULL::varchar AS asset_link_url, pinned AS asset_pinned_position, NULL::varchar AS asset_performance_label,
            status AS asset_status, CONCAT(platform, ad, role, text) AS sm_ad_creative_asset_key
          FROM (VALUES ('meta_ads', 'shared', 'ad-1', 'image', NULL, 'https://cdn.example/a.png', NULL, 'ACTIVE'),
                       ('meta_ads', 'shared', 'ad-2', 'image', NULL, 'https://cdn.example/a.png', NULL, 'ACTIVE'),
                       ('meta_ads', 'shared', 'ad-3', 'image', NULL, 'https://cdn.example/a.png', NULL, 'PAUSED'),
                       ('meta_ads', 'shared', 'ad-1', 'title', 'Hello', NULL, NULL, 'ACTIVE'),
                       ('meta_ads', 'shared', 'ad-2', 'title', 'Hello', NULL, NULL, 'ACTIVE'),
                       ('meta_ads', 'shared', 'ad-3', 'title', 'Hello', NULL, NULL, 'ACTIVE'),
                       ('meta_ads', 'shared', 'ad-1', 'title', 'Hi there', NULL, NULL, 'ACTIVE'),
                       ('google_ads', 'group', NULL, 'title', 'Hello', NULL, 'HEADLINE_1', 'ENABLED'))
            f(platform, creative, ad, role, text, image, pinned, status)
        """)
        shared = query(self.db, "creative_assets", asset_creative="'Meta/shared'")
        self.assertEqual([(r["asset_role"], r["image_url"], r["asset_text"], r["ads"], r["asset_status"]) for r in shared],
                         [("image", "https://cdn.example/a.png", None, 3, "ACTIVE, PAUSED"),
                          ("title", None, "Hello", 3, "ACTIVE"), ("title", None, "Hi there", 1, "ACTIVE")])
        group, = query(self.db, "creative_assets", asset_creative="'Google/group'")
        self.assertEqual((group["asset_text"], group["ads"], group["asset_pinned_position"]), ("Hello", None, "HEADLINE_1"))
        # A narrow selection must precede the 500-creative bound.
        self.assertEqual(len(query(self.db, "creative_assets")), 4)

        self.db.execute("""
          INSERT INTO tenant_sm_transformed_v2.rpt_ad_creative_assets
          SELECT * EXCLUDE (i) REPLACE (i::varchar AS ad_creative_id)
          FROM tenant_sm_transformed_v2.rpt_ad_creative_assets CROSS JOIN range(501) t(i)
          WHERE ad_creative_id = 'group'
        """)
        self.assertEqual(len(query(self.db, "creative_assets")), 500)
        self.assertEqual(query(self.db, "creative_assets", asset_creative="'Meta/shared'"), shared)

    def test_default_acquisition_segments(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_cohort_ltv_by_first_valid_purchase_attribute_no_product_filters AS
          SELECT 'no_filters' AS acquisition_order_filter_dimension, 'all' AS acquisition_order_filter_dimension_value,
            'all_orders' AS sm_order_line_type, 'online_dtc' AS sm_channel, DATE '2020-10-01' AS cohort_month,
            0 AS months_since_first_order, 2 AS cohort_size
        """)
        result = query(self.db, "retention_segments", acquisition="'no_filters'", as_of_month="DATE '2020-10-01'")
        self.assertEqual(result, [])

        self.db.execute("UPDATE tenant_sm_transformed_v2.rpt_cohort_ltv_by_first_valid_purchase_attribute_no_product_filters SET sm_channel = 'etsy'")
        channels = query(self.db, "retention_channels", as_of_month="DATE '2020-10-01'")
        self.assertEqual(channels, [{"acquisition_channel": "Etsy", "coverage": "Showing"}])
        self.assertEqual(query(self.db, "retention_channels", as_of_month="DATE '2018-10-01'"), [])
        unavailable = query(self.db, "retention_channels", acquisition_channel="'amazon'", as_of_month="DATE '2020-10-01'")
        self.assertEqual([r["coverage"] for r in unavailable], ["No cohorts in this window", "Available"])

    def test_month_one_requires_adjacent_mature_cohorts_in_the_same_store(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_cohort_ltv_by_first_valid_purchase_attribute_no_product_filters AS
          SELECT 'no_filters' AS acquisition_order_filter_dimension, 'all' AS acquisition_order_filter_dimension_value,
            'all_orders' AS sm_order_line_type, 'etsy' AS sm_channel, month_start::date AS cohort_month,
            1 AS months_since_first_order, 100 AS cohort_size, buyers AS customer_count, store AS sm_store_id,
            buyers AS cumulative_second_order_count, 10 AS cumulative_order_net_revenue, 5 AS cumulative_order_gross_profit
          FROM (VALUES ('a','2020-06-01',10), ('a','2020-08-01',20), ('a','2020-09-01',30),
                       ('b','2020-09-01',40), ('a','2020-10-01',5)) t(store,month_start,buyers)
        """)
        rows=query(self.db,"retention_month_one",acquisition_channel="'etsy'",acquisition="'no_filters'",as_of_month="DATE '2020-10-01'")
        self.assertEqual(len(rows),4)
        self.assertEqual([round(r["point_change"]) for r in rows if r["point_change"] is not None],[10])
        self.db.execute("""UPDATE tenant_sm_transformed_v2.rpt_cohort_ltv_by_first_valid_purchase_attribute_no_product_filters
                           SET months_since_first_order=3""")
        [older] = query(self.db,"retention_month_one",cohort_age="'3'",acquisition_channel="'etsy'",
                        acquisition="'no_filters'",as_of_month="DATE '2020-10-01'")
        self.assertEqual((older["month_age"],older["lifetime_revenue_per_customer"],older["gross_profit_lifetime_value"]), (3,.1,.05))
        self.assertIsNone(older["point_change"])


    def test_an_incomplete_as_of_month_reads_as_the_latest_completed_one(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_cohort_ltv_by_first_valid_purchase_attribute_no_product_filters AS
          SELECT 'no_filters' AS acquisition_order_filter_dimension, 'all' AS acquisition_order_filter_dimension_value,
            'all_orders' AS sm_order_line_type, 'etsy' AS sm_channel, month_start::date AS cohort_month,
            1 AS months_since_first_order, 100 AS cohort_size, 10 AS customer_count, 'a' AS sm_store_id,
            10 AS cumulative_second_order_count, 10 AS cumulative_order_net_revenue, 5 AS cumulative_order_gross_profit
          FROM (VALUES ('2020-08-01'), ('2020-09-01')) t(month_start)
        """)
        def months(as_of, clock):
            return query(self.db, "retention_month_one", clock=clock, acquisition_channel="'etsy'", acquisition="'no_filters'",
                         as_of_month=f"DATE '{as_of}'")
        # Mid-October, October has unfinished days: it reads as September, whose cohort is not a month old yet.
        october = months("2020-10-01", "2020-10-14T12:00:00Z")
        self.assertEqual(october, months("2020-09-01", "2020-10-14T12:00:00Z"))
        self.assertNotEqual(october, months("2020-10-01", "2020-11-14T12:00:00Z"))

    def test_product_explorer_search_narrows_rows_not_shares(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_order_lines AS
          SELECT day::date AS date, day::timestamp AS order_processed_at_local_datetime, TRUE AS is_order_sm_valid,
            'online_dtc' AS sm_channel, 'store-1' AS sm_store_id, 'shopify' AS source_system, product AS product_id,
            product || '-v' AS product_variant_id, title AS product_title, 'Large' AS product_variant_title,
            NULL AS primary_product_image_url, sku, revenue AS order_line_net_revenue, 1 AS order_line_net_quantity,
            revenue / 2 AS order_line_product_gross_profit, 0 AS order_line_refunds, 0 AS order_line_refund_quantity,
            1 AS order_line_quantity, product || day AS order_line_id, 1 AS order_line_product_cost
          FROM (VALUES ('2020-10-12', 'p1', 'Daily blend', 'DB-L', 100), ('2020-10-13', 'p2', 'Evening tea', 'ET-1', 50),
                       ('2020-10-13', 'p3', 'Morning blend', 'MB-1', 30), ('2020-10-10', 'p1', 'Daily blend', 'DB-L', 80))
            f(day, product, title, sku, revenue)
        """)
        explore = lambda search=None: query(self.db, "product_explorer", product_group="'product'", product_rank="'net_revenue'",
                                            **({"product_search": search} if search else {}))
        rank = lambda mode: query(self.db, "product", product_group="'product'", product_rank="'net_revenue'", product_ranking=mode)
        self.assertEqual([r["product_title"] for r in rank("'gainers'")], ["Daily blend"])
        self.assertEqual(len(rank("'current'")),2)
        self.assertEqual(rank("'decliners'"), [])
        no_baseline = query(self.db, "product_explorer", product_group="'product'", product_rank="'net_revenue'", compare="'off'")
        self.assertEqual({r["period_presence"] for r in no_baseline}, {"Selected period"})
        everything = explore()
        self.assertEqual([r["period_presence"] for r in everything], ["Both periods", "Selected period only", "Selected period only"])
        self.assertEqual([r["product_title"] for r in everything], ["Daily blend", "Evening tea", "Morning blend"])
        self.assertEqual([(r["selected_display"], r["prior_display"], r["change_display"]) for r in everything], [
            ("$100.00", "$80.00", "$20.00"), ("$50.00", None, None), ("$30.00", None, None)])
        units = query(self.db, "product_explorer", product_group="'product'", product_rank="'units'")
        self.assertEqual({float(r["selected_display"]) for r in units}, {1.0})
        blends = explore("' BLEND '")
        self.assertEqual([(r["product_title"], r["value"], r["compare_value"]) for r in blends],
                         [("Daily blend", 100, 80), ("Morning blend", 30, None)])
        self.assertEqual([r["share_of_total"] for r in blends], [everything[0]["share_of_total"], everything[2]["share_of_total"]])
        self.assertEqual([r["product_title"] for r in explore("'et-1'")], ["Evening tea"], "a SKU matches exactly, in any case")
        self.assertEqual([r["product_title"] for r in explore("'p3'")], ["Morning blend"], "a product ID matches exactly")
        self.assertEqual(explore("'ET'"), [], "an ID or SKU never matches in part")
        variants = query(self.db, "product_explorer", product_group="'variant'", product_rank="'net_revenue'", product_search="'p2-v'")
        self.assertEqual([(r["product_title"], r["variant_title"]) for r in variants], [("Evening tea", "Large")])

        self.db.execute("""
          UPDATE tenant_sm_transformed_v2.obt_order_lines SET order_line_net_revenue=100
          WHERE date = DATE '2020-10-10'
        """)
        self.assertEqual(rank("'gainers'"), [])
        self.assertEqual(rank("'decliners'"), [])
        self.db.execute("""
          UPDATE tenant_sm_transformed_v2.obt_order_lines SET order_line_net_revenue=130
          WHERE date = DATE '2020-10-10'
        """)
        self.assertEqual(rank("'gainers'"), [])
        [loss] = rank("'decliners'")
        self.assertEqual((loss["product_title"], loss["value_difference"]), ("Daily blend", -30))
        self.assertEqual(loss["share_of_total"], everything[0]["share_of_total"])

        # A loss that deepens is not positive growth. A negative member has a negative share of a
        # positive total, so the shares still sum to one; a total at or below zero has no shares.
        self.db.execute("""
          UPDATE tenant_sm_transformed_v2.obt_order_lines
          SET order_line_product_gross_profit = CASE WHEN date = DATE '2020-10-10' THEN -5 ELSE -10 END
          WHERE product_id = 'p1'
        """)
        profit = query(self.db, "product_explorer", product_group="'product'", product_rank="'gross_profit'")
        shares = {row["product_title"]: float(row["share_of_total"]) for row in profit}
        self.assertAlmostEqual(shares["Daily blend"], -10 / 30)
        self.assertAlmostEqual(sum(shares.values()), 1.0)
        loss = next(row for row in profit if row["product_title"] == "Daily blend")
        self.assertEqual(loss["value_difference"], -5)
        self.assertIsNone(loss["value_change"])
        self.db.execute("""
          UPDATE tenant_sm_transformed_v2.obt_order_lines SET order_line_product_gross_profit = -100
          WHERE product_id = 'p1' AND date = DATE '2020-10-12'
        """)
        underwater = query(self.db, "product_explorer", product_group="'product'", product_rank="'gross_profit'")
        self.assertTrue(all(row["share_of_total"] is None for row in underwater))
        self.db.execute("""
          UPDATE tenant_sm_transformed_v2.obt_order_lines SET order_line_product_gross_profit = -10
          WHERE product_id = 'p1' AND date = DATE '2020-10-12'
        """)

        self.db.execute("UPDATE tenant_sm_transformed_v2.obt_order_lines SET product_title='Daily blend' WHERE product_id='p2'")
        self.assertEqual([r["product_title"] for r in explore()][:2],
                         ["Daily blend · shopify / p1", "Daily blend · shopify / p2"])
        self.assertEqual(explore("'p2'")[0]["product_title"], "Daily blend · shopify / p2")

    def test_product_day_join_counts_only_selected_dates_across_years(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_order_lines AS
          SELECT day::timestamp AS order_processed_at_local_datetime, TRUE AS is_order_sm_valid,
                 revenue AS order_line_net_revenue, 1 AS order_line_net_quantity
          FROM (VALUES ('2019-12-31', 5), ('2020-01-02', 6), ('2020-12-28', 1),
                       ('2020-12-30', 2), ('2020-12-31', 10), ('2021-01-01', 20),
                       ('2021-01-02', 30), ('2021-01-03', 40)) t(day, revenue)
        """)
        [continuous] = query(self.db, "product_totals",
                             date="selected_calendar.date BETWEEN DATE '2020-12-31' AND DATE '2021-01-02'")
        self.assertEqual((continuous["net_revenue"], continuous["units"]), (60, 3))
        self.assertEqual((continuous["compare_net_revenue"], continuous["compare2_net_revenue"]), (3, 11))
        [split] = query(self.db, "product_totals",
                        date="selected_calendar.date IN (DATE '2020-12-31', DATE '2021-01-02')")
        self.assertEqual((split["net_revenue"], split["units"]), (40, 2))
        self.assertIsNone(split["compare_net_revenue"])
        self.assertIsNone(split["compare2_net_revenue"])

    def test_subscription_movements_include_passive_endings(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_subscriptions_performance_daily AS
          SELECT 'a' AS sm_store_id, * FROM (VALUES (DATE '2020-10-12', 110, 24, 10, 4), (DATE '2020-10-13', 90, 76, 70, 26))
          t(date, subscriptions_active, subscriptions_new, subscriptions_cancelled, subscriptions_cancelled_passive)
        """)
        [row] = query(self.db, "subscription_movement")
        self.assertEqual(str(row.pop("end_date")), "2020-10-13")
        for key in ["starts", "cancellations", "passive"]:
            self.assertIsNone(row.pop("compare_period_" + key))
        self.assertEqual(row, {"opening_active": None, "closing_active": 90, "period_starts": 100,
                               "period_cancellations": 80, "period_passive": 30})

        self.db.execute("""INSERT INTO tenant_sm_transformed_v2.rpt_subscriptions_performance_daily
                        VALUES ('a', DATE '2020-10-10', 90, 12, 5, 0), ('a', DATE '2020-10-11', 107, 15, 5, 0)""")
        [compared] = query(self.db, "subscription_movement")
        self.assertEqual([compared["compare_period_" + key] for key in ["starts", "cancellations", "passive"]], [27, 10, 0])

        flow_rows = query(self.db, "subscription_period_comparison")
        self.assertEqual([(r["measure"], r["selected_count"], r["prior_count"]) for r in flow_rows],
                         [("Starts", 100, 27), ("Active cancellations", 80, 10), ("Passive endings", 30, 0), ("Other balance changes", -7, None)])
        self.assertEqual(compared["opening_active"], 107)
        self.assertEqual(flow_rows[0]["selected_dates"], "2020-10-12 – 2020-10-13")
        self.assertEqual(flow_rows[0]["prior_dates"], "2020-10-10 – 2020-10-11")
        self.assertIsNone(flow_rows[-1]["change_rate"])

    def test_opening_uses_prior_day_closes_for_exactly_the_stores_in_the_period(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_subscriptions_performance_daily AS
          SELECT sm_store_id, day::date AS date, active AS subscriptions_active, starts AS subscriptions_new,
            0 AS subscriptions_cancelled, 0 AS subscriptions_cancelled_passive FROM (VALUES
            ('a','2020-10-11',100,10), ('a','2020-10-12',90,0), ('a','2020-10-13',90,0),
            ('b','2020-10-10',20,0), ('b','2020-10-12',20,0), ('b','2020-10-13',20,0),
            ('other','2020-10-11',50,0)) t(sm_store_id, day, active, starts)
        """)
        [single] = query(self.db, "subscription_movement", store="sm_store_id='a'")
        self.assertEqual((single["opening_active"], single["closing_active"], single["period_starts"]), (100, 90, 0))
        self.assertIsNone(single["compare_period_starts"])
        self.assertIsNone(query(self.db, "subscription_movement")[0]["opening_active"])
        self.db.execute("""INSERT INTO tenant_sm_transformed_v2.rpt_subscriptions_performance_daily
                           VALUES ('b', DATE '2020-10-11', 20, 0, 0, 0)""")
        self.assertEqual(query(self.db, "subscription_movement")[0]["opening_active"], 120)

    def test_subscription_totals_name_missing_store_days_across_the_requested_period(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_subscriptions_performance_daily AS
          SELECT 'a' AS sm_store_id, day::date AS date, 100 AS subscriptions_active, 11 AS subscriptions_new,
            7 AS subscriptions_cancelled, 4 AS subscriptions_cancelled_passive
          FROM (VALUES ('2020-10-03'), ('2020-10-05'), ('2020-10-06')) t(day)
        """)
        def selected_dates(first_day):
            dates = f"selected_calendar.date BETWEEN DATE '{first_day}' AND DATE '2020-10-06'"
            return query(self.db, "subscription_period_comparison", date=dates)[0]["selected_dates"]

        self.assertEqual(selected_dates("2020-10-03"), "2020-10-03 – 2020-10-06 · 1 day missing, totals incomplete")
        self.assertEqual(selected_dates("2020-10-01"), "2020-10-01 – 2020-10-06 · 3 days missing, totals incomplete",
                         "requested days before the first row count")
        self.db.execute("""INSERT INTO tenant_sm_transformed_v2.rpt_subscriptions_performance_daily
                        SELECT 'b', day::date, 100, 11, 7, 4 FROM generate_series(DATE '2020-10-03', DATE '2020-10-06', INTERVAL 1 DAY) d(day)""")
        self.assertEqual(selected_dates("2020-10-03"), "2020-10-03 – 2020-10-06 · 1 day missing, totals incomplete",
                         "a day another store reports is still missing for this one")
        self.db.execute("DELETE FROM tenant_sm_transformed_v2.rpt_subscriptions_performance_daily WHERE date = DATE '2020-10-05'")
        self.assertTrue(selected_dates("2020-10-03").endswith("· 2 days missing, totals incomplete"))
        selected_and_trailing = "selected_calendar.date BETWEEN DATE '2020-10-03' AND DATE '2020-10-08'"
        self.assertTrue(query(self.db, "subscription_period_comparison", date=selected_and_trailing)[0]["selected_dates"]
                        .endswith("· 4 days missing, totals incomplete"), "days after the last row of a closed period count")
        excluded = "selected_calendar.date BETWEEN DATE '2020-10-03' AND DATE '2020-10-06' AND selected_calendar.date NOT IN (DATE '2020-10-04', DATE '2020-10-05')"
        self.assertEqual(query(self.db, "subscription_period_comparison", date=excluded)[0]["selected_dates"], "2020-10-03 – 2020-10-06",
                         "days the Date filter leaves out are not missing")

    def test_subscription_comparison_requires_matching_store_history(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_subscriptions_performance_daily AS
          SELECT sm_store_id, day::date AS date, 10 AS subscriptions_active, 2 AS subscriptions_new,
            1 AS subscriptions_cancelled, 0 AS subscriptions_cancelled_passive FROM (VALUES
            ('a','2020-10-12'), ('a','2020-10-13'), ('b','2020-10-12'), ('b','2020-10-13'),
            ('a','2020-10-10'), ('a','2020-10-11'), ('b','2020-10-11'),
            ('other','2020-10-10'), ('other','2020-10-11')) t(sm_store_id, day)
        """)
        def starts(**filters):
            return query(self.db, "subscription_period_comparison", **filters)[0]

        self.assertIsNone(starts()["prior_count"])
        self.assertEqual(starts(store="sm_store_id='a'")["prior_count"], 4)
        self.db.execute("""INSERT INTO tenant_sm_transformed_v2.rpt_subscriptions_performance_daily
                        VALUES ('b', DATE '2020-10-10', 10, 2, 1, 0)""")
        self.assertEqual(starts()["prior_count"], 8)
        self.db.execute("""DELETE FROM tenant_sm_transformed_v2.rpt_subscriptions_performance_daily
                        WHERE sm_store_id='b' AND date=DATE '2020-10-13'""")
        incomplete = starts()
        self.assertEqual(incomplete["selected_count"], 6)
        self.assertIsNone(incomplete["change_rate"])

    def test_inventory_eligibility_respects_each_stores_source_and_oversold_stock(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_inventory_positions AS
          SELECT *, sm_store_id AS inventory_location_name, k AS sm_product_variant_key, k AS product_title,
              NULL::varchar AS product_variant_title, NULL::varchar AS sku, now() AS inventory_snapshot_at FROM (VALUES
            ('mapped','shopify','physical',true,true,7,'m'),
            ('mapped','shopify','unknown',false,true,50,'x'),
            ('classic','shopify','unknown',false,true,9,'good'),
            ('classic','shopify','unknown',false,true,-2,'oversold'),
            ('classic','shopify','unknown',false,true,0,'empty'),
            ('classic','amazon','marketplace_virtual',false,false,90,'listing'))
          t(sm_store_id, source_system, inventory_location_type, is_inventory_default_total_eligible,
            is_inventory_quantity_eligible, inventory_quantity_available,k);
          CREATE TABLE tenant_sm_transformed_v2.obt_order_lines AS SELECT 'classic' AS sm_store_id,
            'oversold' AS sm_product_variant_key, 'shopify' AS source_system, 28 AS order_line_quantity, true AS is_order_sm_valid,
            CAST((now() AT TIME ZONE 'UTC')::date - 1 AS TIMESTAMP) AS order_processed_at_local_datetime;
        """)
        locations = query(self.db, "inventory_locations")
        self.assertEqual({r["location"]: r["available_units"] for r in locations}, {"mapped": 7, "classic": 7})
        classic = {"store": "sm_store_id='classic'"}
        [stock] = query(self.db, "inventory_totals", **classic)
        self.assertEqual((stock["available_units"], stock["eligible_positions"], stock["out_of_stock_positions"]), (7,3,2))
        cover = {r["variant_key"]: r for r in query(self.db, "stock_cover", **classic)}
        self.assertEqual((cover["oversold"]["available_units"], cover["oversold"]["cover_days"]), (-2,0))
        self.assertIsNone(cover["empty"]["cover_days"])

    def test_stock_cover_counts_only_sales_through_the_sources_holding_the_stock(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_inventory_positions AS
          SELECT 'one' AS sm_store_id, 'physical' AS inventory_location_type, true AS is_inventory_default_total_eligible,
            true AS is_inventory_quantity_eligible, 'Loc' AS inventory_location_name, now() AS inventory_snapshot_at, * FROM (VALUES
            ('shopify','mixed','Tote','Natural','SKU-1',28), ('shopify','amazon only','Bag',NULL,'SKU-2',10),
            ('shopify','untitled','Scarf',' ',NULL,5))
          t(source_system, sm_product_variant_key, product_title, product_variant_title, sku, inventory_quantity_available);
          CREATE TABLE tenant_sm_transformed_v2.obt_order_lines AS
          SELECT 'one' AS sm_store_id, true AS is_order_sm_valid,
            CAST((now() AT TIME ZONE 'UTC')::date - 2 AS TIMESTAMP) AS order_processed_at_local_datetime, * FROM (VALUES
            ('mixed','shopify',14), ('mixed','amazon',30), ('amazon only','amazon',9))
          t(sm_product_variant_key, source_system, order_line_quantity)
        """)
        self.db.execute("""UPDATE tenant_sm_transformed_v2.obt_inventory_positions
            SET inventory_snapshot_at = CASE WHEN sm_product_variant_key='mixed' THEN now() - INTERVAL 35 DAY
                WHEN sm_product_variant_key='untitled' THEN NULL ELSE now() END""")
        cover = {r["variant_key"]: r for r in query(self.db, "stock_cover")}
        self.assertEqual(cover["mixed"]["stock_timing"], "Before sales window")
        self.assertEqual(cover["untitled"]["stock_timing"], "Date unknown")
        stock, = query(self.db, "inventory_totals")
        self.assertEqual((stock["older_positions"], stock["undated_positions"]), (1, 1))
        fields = ["variant", "sold_units", "other_source_units", "cover_days", "sales_status"]
        self.assertEqual([cover["mixed"][f] for f in fields], ["Natural", 14, 30, 56.0, "Sales observed"])
        self.assertEqual([cover["amazon only"][f] for f in fields], ["SKU-2", 0, 9, None, "Sold only through other sources"])
        self.assertEqual([cover["untitled"][f] for f in fields], ["untitled", 0, 0, None, "No recent sales"])

    def test_renewal_stock_distinguishes_shortfall_zero_and_missing_matches(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.dim_subscriptions AS
          SELECT 'one' AS sm_store_id, id AS subscription_id, 'Skio' AS platform, true AS is_active,
            (now() AT TIME ZONE 'UTC')::date AS subscription_next_charge_scheduled_date, 5 AS subscription_quantity, 'UTC' AS reporting_timezone
          FROM (VALUES (1),(2),(3),(4),(5),(6)) t(id);
          CREATE TABLE tenant_sm_transformed_v2.obt_subscriptions AS
          SELECT 'one' AS sm_store_id, 'Skio' AS platform, * FROM (VALUES
            (1,'a','Covered','SUB-A'), (2,'b','Short','SUB-B'), (3,'c','Unobserved','SUB-C'), (4,NULL,'Old kit',NULL),
            (5,NULL,'Old bag','SUB-E'), (6,'f','Keyed',NULL))
          t(subscription_id, sm_product_variant_key, product_title, sku);
          CREATE TABLE tenant_sm_transformed_v2.obt_inventory_positions AS
          SELECT 'one' AS sm_store_id, 'shopify' AS source_system, 'physical' AS inventory_location_type, true AS is_inventory_default_total_eligible,
            true AS is_inventory_quantity_eligible, * FROM (VALUES ('a',8,'Natural','INV-A'), ('b',0,NULL,'INV-B'))
          t(sm_product_variant_key,inventory_quantity_available,product_variant_title,sku);
        """)
        actual = {r["product"]: (r["stock_status"],r["available_units"],r["short_units"],r["due_units"],r["variant"])
                  for r in query(self.db, "renewal_stock")}
        # A variant reads as its stock title, then stock SKU, then subscription SKU, then its key.
        self.assertEqual(actual, {"Covered": ("Sufficient stock",8,0,5,"Natural"), "Short": ("Shortfall",0,5,5,"INV-B"),
                                  "Unobserved": ("Unknown · no eligible stock position",None,None,5,"SUB-C"),
                                  "Keyed": ("Unknown · no eligible stock position",None,None,5,"f"),
                                  "Old kit": ("Unknown · variant unmatched",None,None,5,None),
                                  "Old bag": ("Unknown · variant unmatched",None,None,5,None)})

    def test_cancel_reasons_name_a_variant_by_its_sku_then_its_id(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_subscriptions AS
          SELECT 'one' AS sm_store_id, 'ReCharge' AS platform, id AS subscription_id, DATE '2020-10-12' AS subscription_cancelled_date,
            'Too much' AS cancellation_reason, 'Tote' AS product_title, sku, variant_id, 1 AS order_interval_frequency, 'month' AS order_interval_unit
          FROM (VALUES ('1','SKU-1',11), ('2',' ',12), ('3',NULL,NULL)) t(id, sku, variant_id)
        """)
        rows = query(self.db, "cancel_reasons", date="subscription_cancelled_date = DATE '2020-10-12'")
        self.assertEqual(sorted(r["variant"] for r in rows), ["12", "SKU-1", "Unknown"])


    def test_cancel_reasons_beyond_the_list_combine_in_all_other(self):
        # 101 reasons, the first two ending twice: the 99 largest keep a row and the rest combine last.
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_subscriptions AS
          SELECT 'one' AS sm_store_id, CAST(i AS varchar) AS subscription_id, DATE '2020-10-12' AS subscription_cancelled_date,
            'Reason ' || lpad(CAST(i % 101 AS varchar), 3, '0') AS cancellation_reason, 'Tote' AS product_title, 'SKU' AS sku,
            1 AS variant_id, 1 AS order_interval_frequency, 'month' AS order_interval_unit
          FROM range(103) t(i)
        """)
        reasons = lambda: query(self.db, "cancel_reasons", date="subscription_cancelled_date = DATE '2020-10-12'")
        rows = reasons()
        self.assertEqual((len(rows), sum(r["ended"] for r in rows)), (100, 103))
        self.assertEqual([(r["reason"], r["ended"]) for r in rows[:2]], [("Reason 000", 2), ("Reason 001", 2)])
        self.assertEqual(rows[-1], {"reason": "All other", "product": None, "variant": None, "cadence": None, "ended": 2})
        # 100 combinations fit the list whole.
        self.db.execute("DELETE FROM tenant_sm_transformed_v2.obt_subscriptions WHERE cancellation_reason = 'Reason 100'")
        rows = reasons()
        self.assertEqual((len(rows), sum(r["ended"] for r in rows), rows[-1]["reason"]), (100, 102, "Reason 099"))

    def test_value_per_subscriber_uses_the_charge_providers_original_cohort(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_subscriptions AS SELECT *, 'UTC' AS reporting_timezone
          FROM (VALUES ('one','a','ReCharge',DATE '2020-01-10'), ('one','b','ReCharge',DATE '2020-01-12'),
                       ('one','c','Skio',DATE '2020-01-10'), ('one','a','Skio',DATE '2019-11-01'))
          t(sm_store_id,subscriber_id,platform,subscription_created_date);
          CREATE TABLE tenant_sm_transformed_v2.obt_subscription_charges AS SELECT * FROM (VALUES
            ('one','a',DATE '2020-01-13','USD',100,true),
            ('one','a',DATE '2020-05-01','USD',200,true))
          t(sm_store_id,subscriber_id,charge_process_date,charge_currency_code,charge_net_amount,is_settled_charge)
        """)
        [cohort] = query(self.db, "cohort_value")
        self.assertEqual((cohort["currency"], cohort["people"], cohort["value_per_person"]), ("USD", 2, 50))

    def test_payment_risk_distinguishes_missing_provider_signals_from_zero(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.dim_subscriptions AS SELECT * FROM (VALUES
            ('USD','ReCharge',true,false,false,100), ('USD','Medusa',true,false,false,80),
            ('GBP','Skio',true,false,false,50), ('EUR','ReCharge',true,true,false,70),
            ('EUR','ReCharge',true,true,true,900), ('CAD','Skio',true,true,false,20),
            ('CAD','Skio',true,true,false,NULL), ('JPY','Skio',true,false,false,NULL))
          t(subscription_currency_code,platform,is_active,is_dunning,is_bundle_component,subscription_mrr)
        """)
        rows = query(self.db, "mrr_exposure")
        amounts = {(r["currency"], r["platform"]): (r["monthly_run_rate"], r["active_recovery_mrr"], r["at_risk_mrr"],
                   r["excluded_bundles"], r["unknown_mrr_subscriptions"]) for r in rows}
        self.assertEqual(amounts, {("USD","ReCharge"): (100,0,0,0,0), ("USD","Medusa"): (80,None,None,0,0),
                                   ("GBP","Skio"): (50,0,0,0,0), ("EUR","ReCharge"): (70,70,0,1,0),
                                   ("CAD","Skio"): (20,20,0,0,1), ("JPY","Skio"): (0,0,0,0,1)})

    def test_settled_charges_count_only_positive_net_payments(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_subscription_charges AS
          SELECT 'one' AS sm_store_id, DATE '2020-10-12' AS charge_process_date, 'USD' AS charge_currency_code,
            'recurring' AS charge_sequence, true AS is_settled_charge, * FROM (VALUES (20),(0),(-5),(15)) t(charge_net_amount)
        """)
        [row] = query(self.db, "collections", date="charge_process_date = DATE '2020-10-12'")
        self.assertEqual((row["settlements"], row["collected"]), (2, 30))

    def test_first_renewal_requires_retained_payment_for_each_event(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_subscription_charges AS
          SELECT 'one' AS sm_store_id, 'UTC' AS reporting_timezone, *,
                 ts::timestamptz AS charge_processed_at, ts::date AS charge_process_date FROM (VALUES
            ('free','a','first_order','2020-01-01',true,0), ('free','b','recurring','2020-01-30',true,0),
            ('partial','c','first_order','2020-02-01',true,20), ('partial','d','recurring','2020-02-28',true,15),
            ('full','e','first_order','2020-02-02',true,20), ('full','f','recurring','2020-02-27',true,0),
            ('unsettled','g','first_order','2020-02-03',true,20), ('unsettled','h','recurring','2020-02-04',false,20),
            ('same day','i','first_order','2020-02-05 01:00',true,20), ('same day','j','recurring','2020-02-05 09:00',true,20))
          t(subscriber_id,charge_id,charge_sequence,ts,is_settled_charge,charge_net_amount)
        """)
        # A recurring charge on the first payment's own day is not a renewal.
        [feb] = query(self.db, "first_renewal")
        self.assertEqual((feb["signup_month"], feb["eligible_people"], feb["renewed_people"], feb["renewal_pct"]),
                         ("February 2020", 4, 1, 25.0))

    def test_first_renewal_uses_the_source_payment_date_across_midnight(self):
        self.db.execute("""
          INSERT INTO tenant_sm_transformed_v2.dim_stores VALUES ('a','America/Los_Angeles');
          CREATE TABLE tenant_sm_transformed_v2.obt_subscription_charges AS
          SELECT 'a' AS sm_store_id, 'legacy hash' AS reporting_timezone, 'p' AS subscriber_id,
                 id AS charge_id, seq AS charge_sequence, stamp::timestamptz AS charge_processed_at,
                 day::date AS charge_process_date, true AS is_settled_charge, 15 AS charge_net_amount
          FROM (VALUES ('no stamp','first_order',NULL,'2019-01-01'),
                       ('no day','first_order','2019-01-02 12:00:00Z',NULL),
                       ('signup','first_order','2020-02-01 00:30:00Z','2020-01-31'),
                       ('paid','recurring','2020-05-01 00:30:00Z','2020-04-30')) charges(id,seq,stamp,day)
        """)
        [row] = query(self.db, "first_renewal")
        self.assertEqual((row["signup_month"],row["eligible_people"],row["renewed_people"]),
                         ("January 2020",1,1))

    def test_scheduled_charge_cutoff_uses_its_own_store_calendar(self):
        self.db.execute("""
          INSERT INTO tenant_sm_transformed_v2.dim_stores VALUES
            ('west','America/Los_Angeles'),('east','Asia/Tokyo'),('override','Asia/Tokyo'),('bad','invalid');
          CREATE TABLE tenant_sm_transformed_v2.obt_subscription_charges AS
          SELECT sm_store_id, reporting_timezone, id charge_id, failed is_failed,
             DATE '2026-11-30' charge_scheduled_date, 'USD' charge_currency_code, 10 charge_amount,
             'queued' charge_status, NULL::varchar charge_error_type, NULL::timestamp charge_retry_at
          FROM (VALUES ('west','legacy hash','west due',false),('east','legacy hash','east past due',false),
                       ('override','America/Los_Angeles','valid row wins',false),('bad','invalid','unknown',false),
                       ('missing',NULL,'failed still shown',true)) charges(sm_store_id,reporting_timezone,id,failed)
        """)
        self.db.execute("""UPDATE tenant_sm_transformed_v2.obt_subscription_charges
                           SET charge_retry_at = TIMESTAMP '2026-12-02 10:00:00' WHERE sm_store_id = 'missing'""")
        result = query(self.db,"billing_queue",clock="2026-12-01T00:30:00Z")
        self.assertEqual({r["charge"] for r in result},{"west due","valid row wins","failed still shown"})

    def test_billing_lists_failed_and_scheduled_charges_with_their_own_limits_and_totals(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_subscription_charges AS
          SELECT 'one' AS sm_store_id, 'UTC' AS reporting_timezone, 10 AS charge_amount, NULL::varchar AS charge_error_type, * FROM (
            SELECT 'failed ' || lpad(i::varchar, 2, '0') AS charge_id, true AS is_failed, 'error' AS charge_status,
              (DATE '2026-11-30' - (i % 30)::int) AS charge_scheduled_date, NULL::timestamp AS charge_retry_at, 'USD' AS charge_currency_code
            FROM range(55) t(i)
            UNION ALL SELECT 'old failed', true, 'error', DATE '2026-10-01', NULL, 'USD'
            UNION ALL SELECT 'old failed retrying', true, 'error', DATE '2026-10-01', TIMESTAMP '2026-12-03 00:00:00', 'USD'
            UNION ALL SELECT 'queued ' || lpad(i::varchar, 2, '0'), false, 'queued', (DATE '2026-12-01' + (i % 30)::int), NULL, 'USD' FROM range(60) t(i)
            UNION ALL SELECT 'queued later', false, 'queued', DATE '2026-12-31', NULL, 'USD'
            UNION ALL SELECT 'queued euro', false, 'queued', DATE '2026-12-02', NULL, 'EUR')
        """)
        clock = "2026-12-01T12:00:00Z"
        listed = query(self.db, "billing_queue", clock=clock)
        failed = [r for r in listed if r["billing_state"] == "Failed"]
        scheduled = [r for r in listed if r["billing_state"] == "Scheduled"]
        self.assertEqual((len(failed), len(scheduled)), (50, 50))
        self.assertEqual((failed[0]["charge"], str(failed[0]["due"])), ("failed 00", "2026-11-30"))
        self.assertEqual((scheduled[0]["charge"], str(scheduled[0]["due"])), ("queued 00", "2026-12-01"))
        self.assertNotIn("old failed", {r["charge"] for r in listed})
        # Totals count every charge in each state, before the list's limit, per currency.
        totals = [(r["billing_state"], r["currency"], r["charges"], r["amount_due"]) for r in query(self.db, "billing_totals", clock=clock)]
        self.assertEqual(totals, [("Failed", "USD", 55, 550), ("Scheduled", "USD", 60, 600), ("Scheduled", "EUR", 1, 10)])

    def test_closed_tickets_and_resolution_share_one_population_and_skip_auto_closes(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_customer_support_tickets AS
          SELECT 'one' AS sm_store_id, key AS sm_ticket_key, 'gorgias' AS source_system, 'Support' AS ticket_assignee_team_name,
                 'email' AS ticket_communication_channel, closed::timestamp AS ticket_closed_at_local_datetime,
                 closed::timestamp AS ticket_closed_at, created::timestamp AS ticket_created_at,
                 created::timestamp AS ticket_created_at_local_datetime, csat AS ticket_csat_score, status AS ticket_status,
                 spam AS is_ticket_spam, one_touch AS is_ticket_one_touch
          FROM (VALUES
            ('replied', '2020-10-13 00:12:00', '2020-10-13 01:00:00', 'closed', 4, false, true),
            ('reversed', '2020-10-13 01:02:00', '2020-10-13 01:00:00', 'closed', 4, NULL, false),
            ('no created', NULL, '2020-10-13 01:00:00', 'closed', NULL, false, false),
            ('auto', '2020-10-13 00:59:00', '2020-10-13 01:00:00', 'closed', 5, false, false),
            ('open', '2020-10-12 12:00:00', '2020-10-13 01:00:00', 'open', 4, false, false),
            ('spam', '2020-10-12 12:00:00', '2020-10-13 01:00:00', 'closed', 1, true, true),
            ('undated', '2020-10-13 02:00:00', NULL, 'closed', NULL, false, false),
            ('undated spam', '2020-10-13 02:00:00', NULL, 'closed', NULL, true, false))
          t(key, created, closed, status, csat, spam, one_touch);
          CREATE TABLE tenant_sm_transformed_v2.obt_customer_support_ticket_messages AS
          SELECT 'one' AS sm_store_id, key AS sm_ticket_key, agent AS is_message_from_agent, public AS is_message_public,
            TIMESTAMP '2020-10-13 00:30:00' AS message_sent_at
          FROM (VALUES ('replied',true,true), ('reversed',true,true), ('no created',true,true), ('auto',true,false), ('auto',false,true))
          t(key, agent, public)
        """)
        self.db.execute("""INSERT INTO tenant_sm_transformed_v2.obt_customer_support_ticket_messages VALUES
          ('one','auto',true,true,'2020-10-13 00:58:00'), ('one','auto',true,true,'2020-10-13 01:00:01'),
          ('one','replied',true,true,'2020-10-13 01:00:00')""")
        closed_day = "CAST(ticket_closed_at_local_datetime AS DATE) = DATE '2020-10-13'"
        [team] = query(self.db, "service_quality", date=closed_day)
        # Only the publicly answered ticket with ordered times sets the median; auto-closes do not.
        self.assertEqual((team["closed_count"], team["agent_handled"], team["resolution_hours"], team["single_message_pct"],
                          team["responses"], team["csat_response_rate"]), (4, 1, 0.8, 25.0, 3, 75.0))
        [day] = query(self.db, "closed_tickets", date=closed_day)
        self.assertEqual(day["closed_count"], team["closed_count"])
        created_day = "selected_calendar.date = DATE '2020-10-13'"
        self.assertEqual(query(self.db, "undated_closures", date=created_day), [{"undated_closed": 1}])

    def test_spam_is_never_support_work(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_customer_support_tickets AS
          SELECT 'one' AS sm_store_id, 'Gorgias' AS source_system, key AS sm_ticket_key, key AS ticket_id, 'Subject' AS ticket_subject, NULL::varchar AS ticket_url,
                 'open' AS ticket_status, 'Normal' AS ticket_priority, 'Agent' AS ticket_assignee_full_name,
                 'Support' AS ticket_assignee_team_name, 'email' AS ticket_communication_channel, false AS is_ticket_from_agent,
                 TIMESTAMP '2020-10-12 08:00:00' AS ticket_created_at, TIMESTAMP '2020-10-12 08:00:00' AS ticket_created_at_local_datetime,
                 spam AS is_ticket_spam, NULL::timestamp AS ticket_updated_at, NULL::timestamp AS ticket_closed_at,
                 NULL::timestamp AS ticket_last_message_at
          FROM (VALUES ('real', false), ('unknown', NULL), ('spam', true)) t(key, spam);
          CREATE TABLE tenant_sm_transformed_v2.obt_customer_support_ticket_messages AS
          SELECT 'one' AS sm_store_id, 'spam' AS sm_ticket_key, true AS is_message_from_agent, true AS is_message_public,
            TIMESTAMP '2020-10-12 09:00:00' AS message_sent_at
        """)
        self.assertEqual({r["ticket_id"] for r in query(self.db, "customer_service")}, {"real", "unknown"})
        self.assertEqual({r["backlog_total"] for r in query(self.db, "service_age")}, {2})
        created = "selected_calendar.date = DATE '2020-10-12'"
        self.assertEqual([r["tickets_received"] for r in query(self.db, "ticket_arrivals", date=created)], [2])
        [reply] = query(self.db, "first_reply", date="selected_calendar.date = DATE '2020-10-12'")
        self.assertEqual((reply["opened_count"], reply["replied_count"]), (2, 0))

    def test_first_reply_median_counts_waiting_tickets_at_their_wait_so_far(self):
        # The store's tickets run to 20:00 on Oct 12; an update dated 2099 is skipped, not taken as the cutoff.
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_customer_support_tickets AS
          SELECT 'one' AS sm_store_id, key AS sm_ticket_key, 'gorgias' AS source_system, 'email' AS ticket_communication_channel,
            status AS ticket_status, false AS is_ticket_from_agent, false AS is_ticket_spam,
            created::timestamp AS ticket_created_at, created::timestamp AS ticket_created_at_local_datetime,
            updated::timestamp AS ticket_updated_at, closed::timestamp AS ticket_closed_at, NULL::timestamp AS ticket_last_message_at
          FROM (VALUES
            ('one', '2020-10-12 08:00:00', 'closed', NULL, '2020-10-12 10:00:00'),
            ('five', '2020-10-12 08:00:00', 'open', NULL, NULL),
            ('nine', '2020-10-12 08:00:00', 'open', NULL, NULL),
            -- Still waiting after 3 and 2 hours, one with no status.
            ('waiting', '2020-10-12 17:00:00', 'open', NULL, NULL),
            ('unknown', '2020-10-12 18:00:00', NULL, NULL, NULL),
            -- Closed without a response: no response time.
            ('dropped', '2020-10-12 08:00:00', 'closed', NULL, '2020-10-12 09:00:00'),
            -- Earlier tickets set the cutoff.
            ('earlier', '2020-10-05 08:00:00', 'open', '2020-10-12 20:00:00', NULL),
            ('future', '2020-10-05 08:00:00', 'open', '2099-01-01 00:00:00', NULL)
          ) t(key, created, status, updated, closed);
          CREATE TABLE tenant_sm_transformed_v2.obt_customer_support_ticket_messages AS
          SELECT 'one' AS sm_store_id, key AS sm_ticket_key, true AS is_message_from_agent, true AS is_message_public,
            sent::timestamp AS message_sent_at
          FROM (VALUES ('one', '2020-10-12 09:00:00'), ('five', '2020-10-12 13:00:00'), ('nine', '2020-10-12 17:00:00'),
                       ('nine', '2020-10-12 19:00:00')) t(key, sent)
        """)
        [desk] = query(self.db, "first_reply", clock="2020-10-14T12:00:00Z", date="selected_calendar.date = DATE '2020-10-12'")
        self.assertEqual((desk["channel"], desk["opened_count"], desk["replied_count"]), ("Email", 6, 3))
        # Replies after {1, 5, 9} hours plus waits of 3 and 2 so far: a lower bound, shown while it can still rise.
        self.assertEqual(float(desk["first_reply_hours"]), 3.0)

    def test_running_ages_skip_future_times_column_by_column_and_never_go_negative(self):
        self.db.execute("SET TimeZone = 'UTC'")
        # The store's newest ticket still waits, with an update dated in the future: its creation still sets the
        # cutoff, so its wait so far is 0 h, not negative.
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_customer_support_tickets AS
          SELECT 'one' AS sm_store_id, key AS sm_ticket_key, 'gorgias' AS source_system, channel AS ticket_communication_channel,
            'open' AS ticket_status, false AS is_ticket_from_agent, false AS is_ticket_spam,
            created::timestamp AS ticket_created_at, created::timestamp AS ticket_created_at_local_datetime,
            updated::timestamp AS ticket_updated_at, NULL::timestamp AS ticket_closed_at, NULL::timestamp AS ticket_last_message_at
          FROM (VALUES ('older', 'email', '2020-10-12 08:00:00', NULL), ('newest', 'chat', '2020-10-12 18:00:00', '2099-01-01 00:00:00'),
                       -- Created after now: no wait so far, when a date filter reaches it.
                       ('future', 'sms', '2099-01-01 08:00:00', NULL))
            t(key, channel, created, updated);
          CREATE TABLE tenant_sm_transformed_v2.obt_customer_support_ticket_messages (sm_store_id VARCHAR, sm_ticket_key VARCHAR,
            is_message_from_agent BOOLEAN, is_message_public BOOLEAN, message_sent_at TIMESTAMP);
        """)
        desks = query(self.db, "first_reply", clock="2020-10-14T12:00:00Z",
                      date="selected_calendar.date IN (DATE '2020-10-12', DATE '2099-01-01')")
        self.assertEqual({r["channel"]: r["first_reply_hours"] and float(r["first_reply_hours"]) for r in desks},
                         {"Email": 10.0, "Chat": 0.0, "sms": None})
        # A dispatch dated in the future has not started: the order's transit has no duration yet.
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_shopify_order_fulfillment AS
          SELECT 'one' AS sm_store_id, created::timestamptz AS order_created_at, shipped::timestamptz AS first_fulfilled_at,
            dispatched::timestamptz AS first_in_transit_at, delivered::timestamptz AS first_delivered_at,
            'fulfilled' AS order_fulfillment_status, 0 AS fulfillable_quantity
          FROM (VALUES ('2020-10-12 00:00:00Z', '2020-10-12 01:00:00Z', '2099-01-01 00:00:00Z', NULL),
                       ('2020-10-05 00:00:00Z', '2020-10-06 00:00:00Z', '2020-10-06 00:00:00Z', '2020-10-06 12:00:00Z'),
                       ('2099-01-01 00:00:00Z', NULL, NULL, NULL))
            t(created, shipped, dispatched, delivered)
        """)
        self.db.execute("""UPDATE tenant_sm_transformed_v2.rpt_shopify_order_fulfillment
                           SET order_fulfillment_status = 'unfulfilled', fulfillable_quantity = 1 WHERE first_fulfilled_at IS NULL""")
        weeks = query(self.db, "shipping_speed", clock="2020-10-14T12:00:00Z",
                      date="selected_calendar.date IN (DATE '2020-10-12', DATE '2099-01-01')")
        self.assertEqual([(str(w["created_week"]), w["fulfill_hours"] and float(w["fulfill_hours"]), w["transit_hours"]) for w in weeks],
                         [("2020-10-12", 1.0, None), ("2098-12-29", None, None)])

    def test_subscription_list_uses_the_published_day_across_fall_back(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_subscriptions AS
          SELECT store AS sm_store_id, id AS subscription_id, 'active' AS subscription_status,
                 created::timestamptz AS subscription_created_at, signup::date AS subscription_created_date
          FROM (VALUES ('west','before','2020-11-01 06:59:59Z','2020-10-31'),
                       ('west','first','2020-11-01 07:00:00Z','2020-11-01'),
                       ('west','last','2020-11-02 07:59:59Z','2020-11-01'),
                       ('utc','next','2020-11-02 07:59:59Z','2020-11-02'),
                       ('west','after','2020-11-02 08:00:00Z','2020-11-02')) t(store,id,created,signup)
        """)
        rows = query(self.db, "subscription_list", date="selected_calendar.date = DATE '2020-11-01'")
        self.assertEqual([row["subscription_id"] for row in rows], ["last", "first"])

    def test_us_region_names_and_postal_codes_collapse_only_within_the_us(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_orders AS
          SELECT country AS order_shipping_country_code, region AS order_shipping_state, 'k' AS sm_order_key,
                 10 AS order_net_revenue, TRUE AS is_order_sm_valid, DATE '2020-10-12' AS date,
                 TIMESTAMP '2020-10-12 12:00:00' AS order_processed_at_local_datetime
          FROM (VALUES ('US','Puerto Rico'), ('US','PR'), ('US','US-PR'), ('PR','Puerto Rico'),
                       ('US','Armed Forces Europe'), ('US','AE'), ('US','N.Y.'), ('US','NY')) t(country,region)
        """)
        states = query(self.db, "geography_states")
        self.assertEqual({x["region"]: x["orders"] for x in states}, {"PR": 3, "AE": 2, "NY": 2})
        [day] = query(self.db, "geography_trend", country="'US'", region="'N.Y.'")
        self.assertEqual(day["orders"], 2)
        for region in ["'pr'", "'US-PR'", "'Puerto Rico'"]:
            [day] = query(self.db, "geography_trend", country="'US'", region=region)
            self.assertEqual(day["orders"], 3)
        [day] = query(self.db, "geography_trend", country="'PR'", region="'Puerto Rico'")
        self.assertEqual(day["orders"], 1)


    def test_places_that_sold_only_in_compare_with_show_their_decline(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_orders AS
          SELECT 'one' AS sm_store_id, country AS order_shipping_country_code, region AS order_shipping_state, key AS sm_order_key,
                 revenue AS order_net_revenue, TRUE AS is_order_sm_valid, 'online_dtc' AS sm_channel,
                 day::timestamp AS order_processed_at_local_datetime
          FROM (VALUES ('US','NY','a',50,'2020-10-12 12:00:00'), ('US','NY','b',30,'2020-10-10 12:00:00'),
                       ('US','CA','c',20,'2020-10-11 12:00:00'), ('CA','ON','d',40,'2020-10-10 12:00:00')) t(country,region,key,revenue,day)
        """)
        # Canada sold only in the previous two days: it shows its decline, and the map leaves it blank.
        countries = {r["country"]: (r["orders"], r["map_orders"], r["net_revenue"], r["net_revenue_difference"])
                     for r in query(self.db, "geography")}
        self.assertEqual(countries, {"CA": (0, None, 0, -40), "US": (1, 1, 50, 0)})
        regions = [(r["region"], r["orders"], r["net_revenue_difference"]) for r in query(self.db, "geography_regions", country="'US'")]
        self.assertEqual(regions, [("NY", 1, 20), ("CA", 0, -20)])

    def test_shipping_speed_uses_the_stores_own_creation_day(self):
        self.db.execute("""
          INSERT INTO tenant_sm_transformed_v2.dim_stores VALUES ('west','America/Los_Angeles');
          CREATE TABLE tenant_sm_transformed_v2.rpt_shopify_order_fulfillment AS
          SELECT 'west' AS sm_store_id, created::timestamptz AS order_created_at, NULL::timestamptz AS first_fulfilled_at,
            NULL::timestamptz AS first_in_transit_at, NULL::timestamptz AS first_delivered_at, 'unfulfilled' AS order_fulfillment_status,
            1 AS fulfillable_quantity
          FROM (VALUES ('2020-10-13 03:00:00Z'), ('2020-10-12 09:00:00Z'), ('2020-10-13 09:00:00Z')) t(created)
        """)
        # 03:00 UTC on Oct 13 is the evening of Oct 12 in Los Angeles.
        [week] = query(self.db, "shipping_speed", date="selected_calendar.date = DATE '2020-10-12'")
        self.assertEqual((str(week["created_week"]), week["eligible_orders"]), ("2020-10-12", 2))

    def test_shipping_medians_count_open_orders_at_their_time_so_far(self):
        # The store's rows run to 20:00 on Oct 12; a delivery dated 2099 is skipped, not taken as the cutoff.
        # DuckDB reads a UTC day in its session zone; BigQuery reads it in the UTC zone the SQL names.
        self.db.execute("SET TimeZone = 'UTC'")
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_shopify_order_fulfillment AS
          SELECT 'one' AS sm_store_id, created::timestamptz AS order_created_at, shipped::timestamptz AS first_fulfilled_at,
            dispatched::timestamptz AS first_in_transit_at, delivered::timestamptz AS first_delivered_at,
            status AS order_fulfillment_status, remaining AS fulfillable_quantity
          FROM (VALUES
            -- Shipped after 1, 5 and 9 hours; two delivered after 4 and 6 hours, one in transit for 2 so far.
            ('2020-10-12 00:00:00Z', '2020-10-12 01:00:00Z', '2020-10-12 02:00:00Z', '2020-10-12 06:00:00Z', 'fulfilled', 0),
            ('2020-10-12 00:00:00Z', '2020-10-12 05:00:00Z', '2020-10-12 06:00:00Z', '2020-10-12 12:00:00Z', 'fulfilled', 0),
            ('2020-10-12 00:00:00Z', '2020-10-12 09:00:00Z', '2020-10-12 18:00:00Z', NULL, 'fulfilled', 0),
            -- Open for 3 and 2 hours so far: unfulfilled or partly fulfilled, with units left or none recorded.
            ('2020-10-12 17:00:00Z', NULL, NULL, NULL, 'partial', 2),
            ('2020-10-12 18:00:00Z', NULL, NULL, NULL, 'unfulfilled', NULL),
            -- No duration: nothing left to ship, or fulfilled with no fulfillment time.
            ('2020-10-12 00:00:00Z', NULL, NULL, NULL, 'unfulfilled', 0),
            ('2020-10-12 00:00:00Z', NULL, NULL, NULL, 'partial', 0),
            ('2020-10-12 00:00:00Z', NULL, NULL, NULL, 'fulfilled', NULL),
            -- Earlier orders set the cutoff.
            ('2020-10-05 00:00:00Z', '2020-10-06 00:00:00Z', '2020-10-06 00:00:00Z', '2020-10-12 20:00:00Z', 'fulfilled', 0),
            ('2020-10-05 00:00:00Z', '2020-10-06 00:00:00Z', '2020-10-06 00:00:00Z', '2099-01-01 00:00:00Z', 'fulfilled', 0)
          ) t(created, shipped, dispatched, delivered, status, remaining)
        """)
        [week] = query(self.db, "shipping_speed", clock="2020-10-14T12:00:00Z", date="selected_calendar.date = DATE '2020-10-12'")
        self.assertEqual((str(week["created_week"]), week["eligible_orders"], week["observed_ships"], week["observed_deliveries"]),
                         ("2020-10-12", 8, 3, 2))
        # Shipping {1, 5, 9} plus open orders at 3 and 2 hours; transit {4, 6} plus 2 hours so far. Each is a
        # lower bound, shown while it can still rise.
        self.assertEqual((float(week["fulfill_hours"]), float(week["transit_hours"])), (3.0, 4.0))

    def test_share_within_target_counts_only_records_whose_target_has_passed(self):
        # The newest record sets the cutoff, Oct 12 12:00, so orders created by Oct 10 12:00 are due their 48 hours
        # and tickets created by Oct 11 12:00 their 24 hours.
        self.db.execute("SET TimeZone = 'UTC'")
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_shopify_order_fulfillment AS
          SELECT 'one' AS sm_store_id, created::timestamptz AS order_created_at, shipped::timestamptz AS first_fulfilled_at,
            NULL::timestamptz AS first_in_transit_at, NULL::timestamptz AS first_delivered_at,
            IF(shipped IS NULL, 'unfulfilled', 'fulfilled') AS order_fulfillment_status, IF(shipped IS NULL, 1, 0) AS fulfillable_quantity
          FROM (VALUES
            ('2020-10-06 12:00:00Z', '2020-10-08 11:00:00Z'),  -- 47 h
            ('2020-10-06 12:00:00Z', '2020-10-08 13:00:00Z'),  -- 49 h
            ('2020-10-08 12:00:00Z', NULL),                    -- waiting 4 days
            ('2020-10-10 12:00:00Z', NULL),                    -- waiting exactly 48 h: not shipped, so late
            ('2020-10-11 12:00:00Z', '2020-10-11 13:00:00Z'),  -- 1 h, not due: counting it alone would read a third
            ('2020-10-12 12:00:00Z', NULL)                     -- the newest, not due
          ) t(created, shipped)
        """)
        weeks = query(self.db, "shipping_speed", clock="2020-10-14T12:00:00Z",
                      date="selected_calendar.date BETWEEN DATE '2020-10-05' AND DATE '2020-10-18'")
        self.assertEqual([(str(w["created_week"]), w["shipped_within_target_share"]) for w in weeks],
                         [("2020-10-05", 0.25), ("2020-10-12", None)])
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_customer_support_tickets AS
          SELECT 'one' AS sm_store_id, key AS sm_ticket_key, 'gorgias' AS source_system, channel AS ticket_communication_channel,
            status AS ticket_status, false AS is_ticket_from_agent, false AS is_ticket_spam,
            created::timestamp AS ticket_created_at, created::timestamp AS ticket_created_at_local_datetime,
            NULL::timestamp AS ticket_updated_at, NULL::timestamp AS ticket_closed_at, NULL::timestamp AS ticket_last_message_at
          FROM (VALUES
            ('23 h', 'email', 'open', '2020-10-09 12:00:00'),
            ('25 h', 'email', 'open', '2020-10-09 12:00:00'),
            ('closed without a reply', 'email', 'closed', '2020-10-09 12:00:00'),
            ('waiting 2 days', 'email', 'open', '2020-10-10 12:00:00'),
            ('waiting exactly 24 h', 'email', 'open', '2020-10-11 12:00:00'),
            ('1 h, not due', 'email', 'open', '2020-10-12 06:00:00'),
            ('newest', 'chat', 'open', '2020-10-12 12:00:00')
          ) t(key, channel, status, created);
          CREATE TABLE tenant_sm_transformed_v2.obt_customer_support_ticket_messages AS
          SELECT 'one' AS sm_store_id, key AS sm_ticket_key, true AS is_message_from_agent, true AS is_message_public,
            sent::timestamp AS message_sent_at
          FROM (VALUES ('23 h', '2020-10-10 11:00:00'), ('25 h', '2020-10-10 13:00:00'), ('1 h, not due', '2020-10-12 07:00:00')) t(key, sent)
        """)
        desks = query(self.db, "first_reply", clock="2020-10-14T12:00:00Z",
                      date="selected_calendar.date BETWEEN DATE '2020-10-05' AND DATE '2020-10-12'")
        self.assertEqual({d["channel"]: d["replied_within_target_share"] for d in desks}, {"Email": 0.25, "Chat": None})

        # Of the four due rows in each fixture, one finished exactly on target and one just after.
        self.db.execute("""
          UPDATE tenant_sm_transformed_v2.rpt_shopify_order_fulfillment
            SET first_fulfilled_at = IF(first_fulfilled_at < '2020-10-08 12:00:00Z', '2020-10-08 12:00:00Z', '2020-10-08 12:00:30Z')
            WHERE order_created_at = '2020-10-06 12:00:00Z';
          UPDATE tenant_sm_transformed_v2.obt_customer_support_ticket_messages
            SET message_sent_at = IF(sm_ticket_key = '23 h', '2020-10-10 12:00:00', '2020-10-10 12:00:00.5')
            WHERE sm_ticket_key IN ('23 h', '25 h')
        """)
        filters = dict(clock="2020-10-14T12:00:00Z", date="selected_calendar.date BETWEEN DATE '2020-10-05' AND DATE '2020-10-18'")
        self.assertEqual(query(self.db, "shipping_speed", **filters)[0]["shipped_within_target_share"], 0.25)
        self.assertEqual(query(self.db, "first_reply", **filters)[0]["replied_within_target_share"], 0.25)

    def test_shopify_updates_through_the_earliest_store_latest_sync(self):
        # DuckDB formats in its session zone; BigQuery formats in the UTC zone the SQL names.
        self.db.execute("SET TimeZone = 'UTC'")
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_shopify_order_fulfillment AS
          SELECT sm_store_id, synced::timestamptz AS orders_synced_at
          FROM (VALUES ('a','2020-10-13 08:00:00Z'), ('a','2020-10-13 08:00:00Z'), ('b','2020-10-13 06:30:00Z')) t(sm_store_id, synced)
        """)
        same_year = "2020-12-31T23:00:00Z"
        self.assertEqual(query(self.db, "shopify_updates", clock=same_year), [{"updates_through": "13 Oct 06:30"}])
        self.assertEqual(query(self.db, "shopify_updates", clock=same_year, store="sm_store_id='a'"), [{"updates_through": "13 Oct 08:00"}])
        # A change from an earlier year, such as a store that stopped syncing, shows its year instead of a time.
        self.assertEqual(query(self.db, "shopify_updates", clock="2021-01-01T01:00:00Z"), [{"updates_through": "13 Oct 2020"}])
        self.assertEqual(query(self.db, "shopify_updates", store="sm_store_id='none'"), [])

    def test_age_bands_include_the_records_beyond_the_worklist(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_shopify_order_fulfillment AS
          SELECT 'store' AS sm_store_id, CAST(i AS varchar) AS order_id, CAST(i AS varchar) AS order_name, 'Product' AS order_product_titles_csv,
            'unfulfilled' AS order_fulfillment_status, 1 AS fulfillable_quantity,
            now() - i * INTERVAL '1 hour' AS order_created_at, NULL::varchar AS order_admin_url FROM range(125) AS t(i)
        """)
        self.db.execute("""INSERT INTO tenant_sm_transformed_v2.rpt_shopify_order_fulfillment
                           VALUES ('store', 'old', 'old', 'Product', 'unfulfilled', 1, now() - INTERVAL '100 days', NULL)""")
        self.assertEqual(len(query(self.db, "fulfillment")), 100)
        bands = query(self.db, "fulfillment_age")
        self.assertEqual(sum(band["queue_records"] for band in bands), 126)
        self.assertEqual({band["backlog_total"] for band in bands}, {126})
        self.assertEqual([band["age_band"] for band in bands],
                         ["Under 1 day", "1–2 days", "2–3 days", "3–7 days", "90+ days"])
        self.db.execute("""UPDATE tenant_sm_transformed_v2.rpt_shopify_order_fulfillment
                           SET order_created_at = now() + INTERVAL '2 hours' WHERE order_id = '0'""")
        bands = query(self.db, "fulfillment_age")
        self.assertEqual((bands[-1]["age_band"], bands[-1]["queue_records"]), ("Age unknown", 1))
        self.db.execute("UPDATE tenant_sm_transformed_v2.rpt_shopify_order_fulfillment SET order_fulfillment_status='fulfilled'")
        self.assertEqual(query(self.db, "fulfillment_age"), [{"age_band":"Queue clear","queue_records":0,"backlog_total":0}])
        self.assertEqual(query(self.db, "fulfillment_age", store="sm_store_id='unconnected'"), [])

    def test_fulfillment_filters_reach_every_outstanding_order(self):
        # 150 orders, each n hours old: the list keeps the 100 oldest, and the filters search all of them.
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_shopify_order_fulfillment AS
          SELECT 'store' AS sm_store_id, CAST(1000 + i AS varchar) AS order_id, '#' || CAST(1000 + i AS varchar) AS order_name,
            'Product' AS order_product_titles_csv, IF(i % 2 = 0, 'unfulfilled', 'partial') AS order_fulfillment_status,
            1 AS fulfillable_quantity, now() - i * INTERVAL '1 hour' AS order_created_at,
            IF(i = 3, 'http://admin.example/orders/1003', 'https://admin.shopify.com/store/store/orders/' || CAST(1000 + i AS varchar))
              AS order_admin_url
          FROM range(150) AS t(i)
        """)
        names = lambda **filters: [r["order_name"] for r in query(self.db, "fulfillment", **filters)]
        oldest = names()
        self.assertEqual((len(oldest), oldest[0]), (100, "#1149"))
        self.assertNotIn("#1003", oldest)
        # A search finds an order outside the oldest 100, by name with or without # and by ID.
        self.assertEqual(names(fulfillment_search="'1003'"), ["#1003"])
        self.assertEqual(names(fulfillment_search="' #1003 '"), ["#1003"])
        self.assertEqual(names(fulfillment_search="'100'"), [f"#100{n}" for n in range(9, -1, -1)])
        partial = names(fulfillment_status="'Partially fulfilled'")
        self.assertEqual((len(partial), partial[-1]), (75, "#1001"))
        self.assertEqual(names(waiting="'Under 1 day'"), [f"#{1000 + n}" for n in range(23, -1, -1)])
        self.assertEqual(names(waiting="'2–3 days'", fulfillment_status="'Unfulfilled'"),
                         [f"#{1000 + n}" for n in range(70, 47, -2)])
        self.assertEqual(names(waiting="'Age unknown'"), [])
        links = {r["order_name"]: r["shopify_admin_url"] for r in query(self.db, "fulfillment", fulfillment_search="'100'")}
        self.assertEqual(links["#1004"], "https://admin.shopify.com/store/store/orders/1004")
        self.assertIsNone(links["#1003"], "only a web address opens as a link")

    def test_ticket_filters_match_the_names_the_list_shows(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_customer_support_tickets AS
          SELECT 'one' AS sm_store_id, 'k' || CAST(i AS varchar) AS sm_ticket_key, CAST(5000 + i AS varchar) AS ticket_id,
            IF(i = 7, NULL, 'Where is order ' || CAST(i AS varchar)) AS ticket_subject, 'open' AS ticket_status,
            now() - i * INTERVAL '1 hour' AS ticket_created_at, false AS is_ticket_spam,
            IF(i % 3 = 0, 'high', IF(i % 3 = 1, '', NULL)) AS ticket_priority,
            IF(i % 2 = 0, 'Returns', NULL) AS ticket_assignee_team_name,
            IF(i % 4 = 0, 'EMAIL', IF(i % 4 = 1, 'sms', NULL)) AS ticket_communication_channel,
            IF(i % 5 = 0, 'Agent', NULL) AS ticket_assignee_full_name,
            IF(i = 9, 'ftp://desk/9', 'https://acme.gorgias.com/app/ticket/' || CAST(5000 + i AS varchar)) AS ticket_url
          FROM range(130) AS t(i)
        """)
        rows = lambda **filters: query(self.db, "customer_service", **filters)
        self.assertEqual({r["ticket_id"] for r in rows(ticket_waiting="'Under 1 day'")},
                         {str(5000 + i) for i in range(24)})
        oldest = rows()
        self.assertEqual((len(oldest), oldest[0]["ticket_id"]), (100, "5129"))
        by_id = {r["ticket_id"]: r for r in rows(ticket_search="' 5000 '")}
        self.assertEqual(set(by_id), {"5000"}, "an exact ticket ID, or text in a subject")
        [found] = rows(ticket_search="'5007'")
        self.assertEqual((found["subject"], found["priority"], found["team"], found["channel"], found["assignee"]),
                         ("No subject", "No priority", "Unassigned", "Unknown", "Unassigned"))
        self.assertEqual({r["ticket_id"] for r in rows(ticket_search="'ORDER 12'")}, {"5012"} | {f"51{n}" for n in range(20, 30)})
        self.assertEqual(len(rows(ticket_priority="'high'")), 44)
        self.assertEqual(len(rows(ticket_priority="'No priority'")), 86)
        self.assertEqual(len(rows(ticket_team="'Unassigned'")), 65)
        self.assertEqual({r["channel"] for r in rows(ticket_channel="'Email'")}, {"Email"})
        self.assertEqual(len(rows(ticket_channel="'Email'", ticket_team="'Returns'")), 33)
        self.assertEqual(len(rows(ticket_channel="'Unknown'")), 64)
        self.assertEqual(by_id["5000"]["help_desk_url"], "https://acme.gorgias.com/app/ticket/5000")
        [odd] = rows(ticket_search="'5009'")
        self.assertIsNone(odd["help_desk_url"], "only a web address opens as a link")

    def test_inventory_filters_and_the_sku_drilldown(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_inventory_positions AS
          SELECT 'one' AS sm_store_id, 'shopify' AS source_system, 'physical' AS inventory_location_type,
            true AS is_inventory_default_total_eligible, true AS is_inventory_quantity_eligible,
            'Loc ' || CAST(i % 3 AS varchar) AS inventory_location_name,
            IF(i // 3 = 35, ' F0C ', 'sku-' || CAST(i // 3 AS varchar)) AS sku,
            'Tee ' || CAST(i // 3 AS varchar) AS product_title, IF(i // 3 = 41, 'Blue / XL', 'Default') AS product_variant_title,
            i AS inventory_quantity_available, i + 2 AS inventory_quantity_on_hand, 2 AS inventory_quantity_committed,
            5 AS inventory_quantity_incoming, now() AS inventory_snapshot_at, CAST(i AS varchar) AS sm_inventory_position_key
          FROM range(150) AS t(i)
        """)
        rows = lambda **filters: query(self.db, "inventory", **filters)
        lowest = rows()
        self.assertEqual((len(lowest), lowest[-1]["inventory_quantity_available"]), (100, 99))
        [first] = lowest[:1]
        self.assertEqual((first["inventory_quantity_on_hand"], first["inventory_quantity_committed"], first["inventory_quantity_incoming"]),
                         (2, 2, 5))
        # The drilldown: one SKU at every location, even beyond the lowest 100. Production stores
        # SKUs trimmed and lowercased; legacy or demo tables can keep store casing and padding.
        for typed in ("'sku-45'", "' SKU-45 '"):
            self.assertEqual([r["inventory_location_name"] for r in rows(inventory_sku=typed)], ["Loc 0", "Loc 1", "Loc 2"])
        for typed in ("'f0c'", "'F0C'", "' F0C '"):
            self.assertEqual([r["inventory_location_name"] for r in rows(inventory_sku=typed)], ["Loc 0", "Loc 1", "Loc 2"])
        self.assertEqual({r["inventory_location_name"] for r in rows(inventory_location="'Loc 2'")}, {"Loc 2"})
        self.assertEqual(len(rows(inventory_location="'Loc 2'")), 50)
        self.assertEqual({r["sku"] for r in rows(stock_search="'tee 49'")}, {"sku-49"})
        self.assertEqual({r["sku"] for r in rows(stock_search="'blue'")}, {"sku-41"})
        self.assertEqual(len(rows(stock_search="'sku-4'", inventory_location="'Loc 0'")), 11)

    def test_valid_online_journeys_keep_whole_paths_and_separate_evidence(self):
        self.db.execute("""
          CREATE SCHEMA tenant_sm_experimental;
          CREATE TABLE tenant_sm_transformed_v2.obt_orders AS
          SELECT 'a' sm_store_id, 'online_dtc' sm_channel, i sm_order_key, i!=3 is_order_sm_valid,
            DATE '2020-10-12' order_processed_at_local_datetime, IF(i=4,2,1) sm_valid_order_index,
            i=4 is_recurring_subscription_order FROM range(1,5) t(i);
          CREATE TABLE tenant_sm_experimental.obt_purchase_journeys_with_mta_models AS
          SELECT store sm_store_id, i purchase_sm_order_key, DATE '2020-10-12' purchase_local_datetime,
            IF(n=4,'purchase','visit') sm_event_name, struct_pack(marketing_channel := IF(n=4,9,NULL)) days_to_conversion,
            struct_pack(marketing_channel := CASE WHEN n=2 THEN 'B' WHEN n!=4 THEN 'A' END) dimension_value,
            struct_pack(marketing_channel := (n=1)::integer) first_touch_conversion_impact,
            struct_pack(marketing_channel := (n=3)::integer) last_touch_conversion_impact,
            struct_pack(marketing_channel := IF(n=4,0,1/3)) linear_conversion_impact
          FROM (VALUES ('a',1),('a',3),('b',2)) stores(store,i) CROSS JOIN range(1,5) t(n);
          -- Local evening on the next UTC day, local morning on the previous one, and a discount on a
          -- later local day whose UTC day is selected: signals are partitioned by UTC day.
          CREATE TABLE tenant_sm_transformed_v2.fct_order_attribution_signals AS
          SELECT 'a' sm_store_id, 1 sm_order_key, local::timestamp order_processed_at_local_datetime, utc::timestamp order_processed_at,
            IF(n=0,1,NULL) sm_utm_final_source_priority, '(other)' sm_marketing_channel,
            'sample' sm_utm_source, 'social' sm_utm_medium, 'raw' sm_attribution_inference_method,
            'pps_response' evidence_source, CASE n WHEN 0 THEN 'traffic_source_candidate' WHEN 3 THEN 'order_discount_code'
              ELSE 'zero_party_candidate' END evidence_type, 'parsed' attribution_signal_parsed
          FROM (VALUES (0,'2020-10-12 21:00:00','2020-10-13 01:00:00'), (1,'2020-10-12 09:00:00','2020-10-12 13:00:00'),
                       (2,'2020-10-12 07:00:00','2020-10-11 22:00:00'), (3,'2020-10-14 03:00:00','2020-10-13 22:00:00')) t(n,local,utc);
        """)
        filters = dict(store="sm_store_id='a'", journey_cohort="'First purchase'")
        health = {r["coverage"]: r for r in query(self.db, "journey_health", **filters)}
        self.assertEqual(health["Comparable"]["returned"], 1)
        self.assertEqual(health["No linked journey"]["orders"], 1)
        self.assertEqual(sum(r["orders"] for r in health.values()), 2)
        channels = {r["channel"]: r for r in query(self.db,"channel_roles", **filters)}
        self.assertAlmostEqual(channels["A"]["linear_credit"], 2/3)
        self.assertEqual(channels["B"]["assists"], 1)
        self.assertEqual(query(self.db, "journey_paths", journey_channel="'B'", **filters), [])
        self.assertEqual(query(self.db, "journey_paths", journey_channel="'A'", **filters)[0]["after_week"], 1)
        evidence = query(self.db,"journey_evidence", **filters)
        self.assertEqual(sum(r["orders"] for r in evidence), 2)
        self.assertEqual(sum(r["survey_orders"] for r in evidence), 1)
        self.assertEqual(sum(r["discount_orders"] for r in evidence), 0)
        # A retained example must disappear after the cohort, date or store changes. Each signal is
        # listed once, though more than one shift of its UTC day falls in the two selected days.
        selected = dict(filters, journey_example="1")
        self.assertEqual(sorted(r["evidence_group"] for r in query(self.db, "journey_order", **selected)),
                         ["Contextual survey / zero-party evidence"] * 2 + ["Published primary winner"])
        self.assertEqual(query(self.db, "journey_order", order="1", **filters), [])
        for changed in (dict(journey_cohort="'Repeat recurring'"), dict(store="sm_store_id='b'"), dict(date="FALSE")):
            self.assertEqual(query(self.db, "journey_order", **(selected | changed)), [])
        self.assertEqual(len(query(self.db, "order_attribution", order="1", store="sm_store_id='a'",
                                   date="selected_calendar.date = DATE '2020-10-12'")), 3)
        self.assertEqual(sum(r["orders"] for r in query(self.db,"journey_health",journey_cohort="'All online'")),3)

    def test_paid_attribution_distinguishes_placements_and_combines_days(self):
        self.db.execute("""
          CREATE SCHEMA tenant_sm_experimental;
          CREATE TABLE tenant_sm_experimental.rpt_ad_attribution_performance_daily AS
          SELECT 'Meta' AS source_system, 'Campaign' AS ad_campaign_name, creative AS ad_name,
                 'online_dtc' AS sm_channel, 'prospecting' AS ad_campaign_tactic, 'ad_level' AS waterfall_level,
                 'c' AS ad_campaign_id, placement AS ad_group_id, 'a' AS ad_id, 10 AS ad_spend,
                 1 AS ad_platform_reported_conversions, 1 AS sm_first_touch_conversions,
                 1 AS sm_linear_conversions, 1 AS sm_last_touch_conversions, day::date AS date
          FROM (VALUES ('One','g1'), ('One','g2'), ('Two','g3')) ads(creative,placement)
          CROSS JOIN (VALUES ('2020-10-12'), ('2020-10-13')) calendar(day)
        """)
        result = query(self.db, "paid_attribution")
        self.assertEqual([r["creative"] for r in result], ["One · c/g1/a", "One · c/g2/a", "Two"])
        self.assertEqual([r["spend"] for r in result], [20, 20, 20])

        self.assertEqual(result[0]["placement_count"], 3)
        self.db.execute("""INSERT INTO tenant_sm_experimental.rpt_ad_attribution_performance_daily
          SELECT 'Meta', 'Campaign', 'Tail', 'online_dtc', 'prospecting', 'ad_level', 'c', 'tail', i, 1,
                 0, 0, 0, 0, DATE '2020-10-12' FROM range(100) t(i)""")
        top = query(self.db, "paid_attribution")
        self.assertEqual(len(top), 100)
        self.assertEqual(top[0]["placement_count"], 103)
        self.assertAlmostEqual(top[0]["listed_spend_share"], 157/160)
        self.assertEqual(top[0]["listed_last_share"], 1)

    def test_attribution_model_totals_survive_the_table_limit(self):
        self.db.execute("""
          CREATE SCHEMA tenant_sm_experimental;
          CREATE TABLE tenant_sm_experimental.obt_purchase_journeys_with_mta_models AS
          SELECT 'a' AS sm_store_id, DATE '2020-10-12' AS purchase_local_datetime,
                 struct_pack(marketing_channel := CASE WHEN NOT opening THEN 'Closer'
                         WHEN i <= 3 THEN 'Other channels' ELSE concat('Open-',i) END) AS dimension_value,
                 struct_pack(marketing_channel := opening::integer) AS first_touch_conversion_impact,
                 struct_pack(marketing_channel := (NOT opening)::integer) AS last_touch_conversion_impact
          FROM range(1,109) orders(i) CROSS JOIN (VALUES (true),(false)) touches(opening)
        """)
        filters = {"store": "sm_store_id='a'", "date":"purchase_local_datetime=DATE '2020-10-12'"}
        result = query(self.db, "model_comparison", **filters)
        self.assertLessEqual(len(result), 100)
        self.assertEqual(len({r["channel"] for r in result}),len(result))
        self.assertEqual((sum(r["first_credit"] for r in result),sum(r["last_credit"] for r in result)),(108,108))
        self.assertEqual((result[0]["channel"],result[0]["last_credit"]),("Closer",108))
        # A real channel named Other channels stays its own row; the rollup is All other channels, last.
        other = next(r for r in result if r["channel"] == "Other channels")
        self.assertEqual(other["first_credit"], 3)
        self.assertEqual(result[-1]["channel"], "All other channels")
        self.db.execute("DELETE FROM tenant_sm_experimental.obt_purchase_journeys_with_mta_models WHERE dimension_value.marketing_channel LIKE 'Open-%'")
        result = query(self.db, "model_comparison", **filters)
        self.assertEqual([(r["channel"],r["first_credit"],r["last_credit"]) for r in result],
                         [("Closer",0,108),("Other channels",3,0)])

    def mta_orders(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_orders AS
          SELECT 'a' sm_store_id, i sm_order_key, TRUE is_order_sm_valid, 'online_dtc' sm_channel,
            TIMESTAMP '2020-10-12 10:00:00' order_processed_at_local_datetime,
            1 sm_valid_order_index, FALSE is_recurring_subscription_order, i = 3 is_first_subscription_order,
            IF(i = 3, 'Subscription', 'One-time') sm_order_type, 'Podcast' sm_zero_party_attribution_source,
            'google.com' sm_order_referrer_domain, '/shop' sm_order_landing_page,
            CASE i WHEN 1 THEN '(none) / (none)' WHEN 2 THEN '(direct) / (none)' ELSE 'google / cpc' END sm_utm_source_medium,
            IF(i <= 2, '(not set)', 'winter') sm_utm_campaign, 100 order_net_revenue
          FROM range(1,6) t(i)
        """)

    def test_mta_depth_sorts_by_count_and_keeps_zero_count_journeys_at_minimum_one(self):
        # Every struct carries all six dimensions, as the published table does, each with the same value.
        # Each journey is one touch and one purchase row with its distinct-value count.
        def dims(value, plural=False):
            names = ["marketing_channels", "ads", "campaigns", "ad_groups", "landing_pages", "email_sms"] if plural \
                else ["marketing_channel", "ad", "campaign", "ad_group", "landing_page", "email_sms"]
            return "struct_pack(" + ", ".join(f"{n} := {value}" for n in names) + ")"
        self.db.execute(f"""
          CREATE SCHEMA tenant_sm_experimental;
          CREATE TABLE tenant_sm_experimental.obt_purchase_journeys_with_mta_models AS
          SELECT 'a' sm_store_id, k purchase_sm_order_key, TIMESTAMP '2020-10-12 10:00:00' purchase_local_datetime,
            IF(purchase,'purchase','visit') sm_event_name, 100::decimal(18,2) purchase_order_revenue,
            {dims("IF(purchase, NULL, 'Paid')")} dimension_value,
            {dims("IF(purchase, 0, 100)::decimal(18,2)")} first_touch_revenue_impact,
            {dims("IF(purchase, 0, 100)::decimal(18,2)")} last_touch_revenue_impact,
            {dims("IF(purchase, 0, 100)::double")} linear_revenue_impact,
            {dims("IF(purchase, 0, 1)")} first_touch_conversion_impact,
            {dims("IF(purchase, 0, 1)")} last_touch_conversion_impact,
            {dims("IF(purchase, 0, 1)::double")} linear_conversion_impact,
            {dims("true", plural=True)} sm_is_purchase_attributable_by,
            {dims("n", plural=True)} unique_dimension_value_count,
            {dims("1")} days_to_conversion
          FROM (VALUES (1,0),(2,2),(3,10),(4,11),(5,3)) j(k,n) CROSS JOIN (VALUES (true),(false)) rows(purchase)
        """)
        self.mta_orders()
        scope = dict(store="sm_store_id='a'", mta_dimension="'marketing_channel'")
        def count(**filters):
            return query(self.db, "mta_model_totals", mta_min_values="1", **scope, **filters)[0]["modeled_purchases"]
        self.assertEqual(count(mta_none="'exclude'", mta_direct="'exclude'", mta_unset="'exclude'"), 3)
        self.assertEqual(count(mta_subscription="'first'", mta_survey="'pod'", mta_referrer="'google'", mta_landing="'shop'"), 1)
        self.assertEqual(count(mta_purchase="'repeat'"), 0)
        depth = query(self.db, "mta_depth", mta_min_values="1", **scope)
        # Text order would put 10 or more before 2.
        self.assertEqual([(r["distinct_values"], r["purchases"]) for r in depth],
                         [("0", 1), ("2", 1), ("3", 1), ("10 or more", 2)])
        self.assertEqual([r["distinct_values"] for r in query(self.db, "mta_depth", mta_min_values="3", **scope)],
                         ["3", "10 or more"])

    def test_mta_depth_counts_purchases_the_models_can_credit_differently(self):
        # By ad: order 1 has one ad. Order 2 has one ad and a later brand-search visit, which only last touch
        # credits and the distinct count leaves out. Order 3 has two ads, and its first and last touch agree.
        self.db.execute("""
          CREATE SCHEMA tenant_sm_experimental;
          CREATE TABLE tenant_sm_experimental.obt_purchase_journeys_with_mta_models AS
          SELECT 'a' sm_store_id, k purchase_sm_order_key, TIMESTAMP '2020-10-12 10:00:00' purchase_local_datetime,
            IF(ad IS NULL, 'purchase', 'visit') sm_event_name, 100::decimal(18,2) purchase_order_revenue,
            struct_pack(marketing_channel := NULL::varchar, ad := ad, campaign := ad, ad_group := ad, landing_page := ad, email_sms := ad) dimension_value,
            """ + ", ".join(f"struct_pack(marketing_channel := {v}, ad := {v}, campaign := {v}, ad_group := {v}, landing_page := {v}, email_sms := {v}) {name}"
                           for name, v in (("first_touch_revenue_impact", "100 * f"), ("last_touch_revenue_impact", "100 * l"), ("linear_revenue_impact", "100 * s"),
                                           ("first_touch_conversion_impact", "f"), ("last_touch_conversion_impact", "l"), ("linear_conversion_impact", "s"),
                                           ("days_to_conversion", "1"))) + """,
            struct_pack(marketing_channels := true, ads := true, campaigns := true, ad_groups := true, landing_pages := true, email_sms := true) sm_is_purchase_attributable_by,
            struct_pack(marketing_channels := n, ads := n, campaigns := n, ad_groups := n, landing_pages := n, email_sms := n) unique_dimension_value_count
          FROM (VALUES (1,1,NULL,0,0,0.0), (1,1,'Tote',1,1,1.0), (2,1,NULL,0,0,0.0), (2,1,'Tote',1,0,1.0), (2,1,'Brand',0,1,0.0),
                       (3,2,NULL,0,0,0.0), (3,2,'Tote',1,0,0.4), (3,2,'Bag',0,0,0.3), (3,2,'Tote',0,1,0.3)) t(k,n,ad,f,l,s)
        """)
        self.mta_orders()
        depth = query(self.db, "mta_depth", store="sm_store_id='a'", mta_dimension="'ad'", mta_min_values="1")
        self.assertEqual([(r["distinct_values"], r["purchases"], r["can_differ"]) for r in depth], [("1", 2, 1), ("2", 1, 1)])

    def test_mta_models_chart_draws_the_table_s_first_ten_values(self):
        self.db.execute("""
          CREATE SCHEMA tenant_sm_experimental;
          CREATE TABLE tenant_sm_experimental.obt_purchase_journeys_with_mta_models AS
          SELECT 'a' sm_store_id, 1 purchase_sm_order_key, TIMESTAMP '2020-10-12 10:00:00' purchase_local_datetime,
            IF(i = 0, 'purchase', 'visit') sm_event_name, 78::decimal(18,2) purchase_order_revenue,
            """ + ", ".join(f"struct_pack(marketing_channel := {v}, ad := {v}, campaign := {v}, ad_group := {v}, landing_page := {v}, email_sms := {v}) {name}"
                           for name, v in (("dimension_value", "'Page ' || i"), ("first_touch_revenue_impact", "IF(i = 1, 78, 0)"),
                                           ("last_touch_revenue_impact", "IF(i = 12, 78, 0)"), ("linear_revenue_impact", "i"),
                                           ("first_touch_conversion_impact", "IF(i = 1, 1, 0)"), ("last_touch_conversion_impact", "IF(i = 12, 1, 0)"),
                                           ("linear_conversion_impact", "i / 78"), ("days_to_conversion", "1"))) + """,
            struct_pack(marketing_channels := true, ads := true, campaigns := true, ad_groups := true, landing_pages := true, email_sms := true) sm_is_purchase_attributable_by,
            struct_pack(marketing_channels := 12, ads := 12, campaigns := 12, ad_groups := 12, landing_pages := 12, email_sms := 12) unique_dimension_value_count
          FROM range(13) t(i)
        """)
        self.mta_orders()
        scope = dict(store="sm_store_id='a'", mta_dimension="'landing_page'", mta_min_values="1")
        table = query(self.db, "mta_models", **scope)
        chart = query(self.db, "mta_models_chart", **scope)
        self.assertEqual(len(table), 12)
        self.assertEqual([r["dimension_value"] for r in chart], [f"Page {i}" for i in range(12, 2, -1)])
        self.assertEqual(chart, [{key: row[key] for key in chart[0]} for row in table[:10]])

    def test_mta_compare_counts_orders_once_across_missing_and_conflicting_sources(self):
        # Journey 6 is outside the selected orders, and still shows google is a channel the models credit. Only
        # store b credits email, so store a's email order is one its journeys could not have matched.
        self.mta_orders()
        self.db.execute("""
          CREATE SCHEMA tenant_sm_experimental;
          CREATE TABLE tenant_sm_experimental.obt_purchase_journeys_with_mta_models AS
          SELECT store sm_store_id, i purchase_sm_order_key, TIMESTAMP '2020-10-12 10:00:00' purchase_local_datetime,
            IF(purchase,'purchase','visit') sm_event_name, struct_pack(marketing_channels := true) sm_is_purchase_attributable_by,
            struct_pack(marketing_channel := IF(purchase,0,1)) last_touch_conversion_impact,
            struct_pack(marketing_channel := channel) dimension_value
          FROM (VALUES ('a',1,'meta'),('a',2,'meta'),('a',3,'meta'),('a',4,'meta'),('a',6,'google'),('b',4,'email')) t(store,i,channel) CROSS JOIN (VALUES (true),(false)) rows(purchase);
          CREATE TABLE tenant_sm_transformed_v2.fct_order_attribution_signals AS
          SELECT 'a' sm_store_id, i sm_order_key, 1 sm_utm_final_source_priority, channel sm_marketing_channel,
            TIMESTAMP '2020-10-12 15:00:00' order_processed_at, TIMESTAMP '2020-10-12 10:00:00' order_processed_at_local_datetime
          FROM (VALUES (1,'google'),(2,'meta'),(3,'meta'),(3,'google'),(4,'email')) t(i,channel);
        """)
        # A direct visit or a tag no channel rule matched names no channel, though it is the order's one winner.
        for unnamed in ("(none)", "(other)", " "):
            self.db.execute("UPDATE tenant_sm_transformed_v2.fct_order_attribution_signals SET sm_marketing_channel = ? WHERE sm_order_key = 4", [unnamed])
            rows = {r["comparison"]: r["orders"] for r in query(self.db, "mta_compare", store="sm_store_id='a'")}
            self.assertEqual(rows, {"Same channel": 1, "Different channel": 1, "No clear order source": 2, "No journey credit": 1}, unnamed)
        self.db.execute("UPDATE tenant_sm_transformed_v2.fct_order_attribution_signals SET sm_marketing_channel = 'email' WHERE sm_order_key = 4")
        rows = query(self.db, "mta_compare", store="sm_store_id='a'")
        self.assertEqual({r['comparison']: r['orders'] for r in rows},
                         {'Same channel': 1, 'Different channel': 1, "Order source the models don't credit": 1,
                          'No clear order source': 1, 'No journey credit': 1})
        self.assertEqual(sum(r['revenue'] for r in rows), 500)
        different = next(r for r in rows if r['comparison'] == 'Different channel')
        self.assertEqual((different["order_key"], different["order_source"], different["journey_last"]), (1, "Google", "Meta"))
        outside = next(r for r in rows if r['comparison'] == "Order source the models don't credit")
        self.assertEqual((outside["order_key"], outside["order_source"], outside["journey_last"]), (4, "Email", "Meta"))
        self.db.execute("""
          UPDATE tenant_sm_transformed_v2.obt_orders SET sm_valid_order_index = 2,
            is_recurring_subscription_order = true, sm_order_type = 'Subscription & One-time' WHERE sm_order_key = 1
        """)
        recurring = query(self.db, "mta_compare", mta_subscription="'recurring'", mta_cart="'mixed'")
        self.assertEqual(recurring, [different])
        self.db.execute("""
          INSERT INTO tenant_sm_experimental.obt_purchase_journeys_with_mta_models
          SELECT * REPLACE (struct_pack(marketing_channel := 'search') AS dimension_value)
          FROM tenant_sm_experimental.obt_purchase_journeys_with_mta_models
          WHERE purchase_sm_order_key = 1 AND sm_event_name = 'visit'
        """)
        ambiguous, = query(self.db, "mta_compare", mta_subscription="'recurring'")
        self.assertEqual((ambiguous["comparison"], ambiguous["journey_last"]), ("No journey credit", None))

    def test_mta_ads_names_platforms_and_ads_and_keeps_what_names_no_ad(self):
        self.db.execute("""
          CREATE SCHEMA tenant_sm_experimental;
          CREATE TABLE tenant_sm_experimental.rpt_ad_attribution_performance_daily AS
          SELECT 'a' sm_store_id, DATE '2020-10-12' date, channel sm_channel, platform source_system, level || '_level' waterfall_level,
            id ad_id, name ad_name, 'Campaign' ad_campaign_name, tactic ad_campaign_tactic, NULL ad_creative_image_url, spend::double ad_spend,
            1.0 sm_first_touch_revenue, 1.0 sm_linear_revenue, 1.0 sm_last_touch_revenue, 2.0 ad_platform_reported_revenue
          FROM (VALUES ('online_dtc','ad','meta_ads','1','Tote','prospecting',10), ('online_dtc','ad','facebook_ads','1','Tote','prospecting',5),
                       ('online_dtc','ad','google_ads','2',NULL,'prospecting',4), ('online_dtc','ad','google_ads','3','Search','brand',100),
                       ('online_dtc','ad','meta_ads','90000000535607','Bag','prospecting',2), ('online_dtc','ad','meta_ads','5','Bag','prospecting',1),
                       ('online_dtc','ad','meta_ads',NULL,'No ID','prospecting',50), ('online_dtc','campaign','google_ads',NULL,NULL,'prospecting',3),
                       ('amazon','ad_group','amazon_ads',NULL,NULL,'prospecting',900)) t(channel,level,platform,id,name,tactic,spend)
        """)
        ads = query(self.db, "mta_ads", store="sm_store_id='a'", date="date = DATE '2020-10-12'")
        # Meta's two stored codes are one platform, so one ad ID is one row; brand campaigns get no credit;
        # a name two ads share starts with the end of each one's ID; whatever names no ad is one row, first.
        self.assertEqual([(r["platform"], r["ad_id"], r["ad_name"], r["spend"]) for r in ads],
                         [(None, None, "Not matched to a specific ad", 53), ("Meta", "1", "Tote", 15), ("Google", "2", "Unnamed ad", 4),
                          ("Meta", "90000000535607", "#535607 · Bag", 2), ("Meta", "5", "#5 · Bag", 1)])
        self.assertEqual({r["ad_count"] for r in ads}, {4})
        self.assertEqual((ads[0]["last_revenue"], ads[0]["last_roas"]), (2, None))
        # Past 200 ads the rest are one row, last, so the rows still add up to every ad's spend and credit.
        self.db.execute("""
          INSERT INTO tenant_sm_experimental.rpt_ad_attribution_performance_daily
          SELECT 'a', DATE '2020-10-12', 'online_dtc', 'meta_ads', 'ad_level', 'tail-' || i, 'Tail ' || i, 'Campaign', 'prospecting', NULL, 0.5, 1, 1, 1, 2
          FROM range(200) t(i)
        """)
        ads = query(self.db, "mta_ads", store="sm_store_id='a'", date="date = DATE '2020-10-12'")
        self.assertEqual(len(ads), 202)
        self.assertEqual(sum(r["ad_id"] is not None for r in ads), 200)
        self.assertEqual({r["ad_count"] for r in ads}, {204})
        rest = ads[-1]
        self.assertEqual([rest[key] for key in ("ad_name", "ad_id", "platform", "campaign", "spend", "last_revenue", "last_roas")],
                         ["All other ads", None, None, None, 2, 4, 2])
        self.assertEqual((sum(r["spend"] for r in ads), sum(r["linear_revenue"] for r in ads)), (75 + 100, 7 + 200))

    def test_mta_shows_channels_as_words_and_filters_by_either_name(self):
        # One journey: a touch and its purchase row, the same value in every dimension.
        def dims(value, plural=False):
            names = ["marketing_channels", "ads", "campaigns", "ad_groups", "landing_pages", "email_sms"] if plural \
                else ["marketing_channel", "ad", "campaign", "ad_group", "landing_page", "email_sms"]
            return "struct_pack(" + ", ".join(f"{n} := {value}" for n in names) + ")"
        self.db.execute(f"""
          CREATE SCHEMA tenant_sm_experimental;
          CREATE TABLE tenant_sm_experimental.obt_purchase_journeys_with_mta_models AS
          SELECT 'a' sm_store_id, 1 purchase_sm_order_key, TIMESTAMP '2020-10-12 10:00:00' purchase_local_datetime,
            IF(purchase,'purchase','visit') sm_event_name, 100::decimal(18,2) purchase_order_revenue, 'ga4' source_system,
            {dims("IF(purchase, NULL, 'google_search_non_brand')")} dimension_value,
            {dims("IF(purchase, 0, 100)::decimal(18,2)")} first_touch_revenue_impact,
            {dims("IF(purchase, 0, 100)::decimal(18,2)")} last_touch_revenue_impact,
            {dims("IF(purchase, 0, 100)::double")} linear_revenue_impact,
            {dims("IF(purchase, 0, 1)")} first_touch_conversion_impact,
            {dims("IF(purchase, 0, 1)")} last_touch_conversion_impact,
            {dims("IF(purchase, 0, 1)::double")} linear_conversion_impact,
            {dims("true", plural=True)} sm_is_purchase_attributable_by,
            {dims("1", plural=True)} unique_dimension_value_count,
            {dims("2")} days_to_conversion
          FROM (VALUES (true),(false)) rows(purchase)
        """)
        self.mta_orders()
        scope = dict(store="sm_store_id='a'", mta_min_values="1")
        channel = dict(scope, mta_dimension="'marketing_channel'")
        self.assertEqual([r["dimension_value"] for r in query(self.db, "mta_models", **channel)], ["Google search non brand"])
        self.assertEqual([r["first_value"] for r in query(self.db, "mta_days", **channel)], ["Google search non brand"])
        for typed in ("'google_search_non_brand'", "'Google search non brand'"):
            self.assertEqual(len(query(self.db, "mta_models", mta_first_value=typed, mta_last_value=typed, **channel)), 1)
        self.assertEqual(query(self.db, "mta_models", mta_first_value="'Meta'", **channel), [])
        # Other dimensions show and match exactly what is stored.
        ad = dict(scope, mta_dimension="'ad'")
        self.assertEqual([r["dimension_value"] for r in query(self.db, "mta_models", **ad)], ["google_search_non_brand"])
        self.assertEqual(query(self.db, "mta_models", mta_first_value="'Google search non brand'", **ad), [])

    def test_attribution_health_counts_valid_online_orders_by_one_reason_each(self):
        # Orders 1-7: creditable, a purchase-only renewal, email or SMS only, an unmatched tag, brand search,
        # only (not set) tags, and one with no tracked journey. Order 8 is not valid. Orders 9 and 10 are repeat
        # orders missing one renewal field each, so neither is a renewal; neither has a journey.
        self.db.execute("""
          CREATE SCHEMA tenant_sm_experimental;
          CREATE TABLE tenant_sm_transformed_v2.obt_orders AS
          SELECT 'a' sm_store_id, 'online_dtc' sm_channel, i sm_order_key, i != 8 is_order_sm_valid,
            TIMESTAMP '2020-10-12 10:00:00' order_processed_at_local_datetime,
            CASE WHEN i = 10 THEN NULL WHEN i IN (2, 9) THEN 2 ELSE 1 END sm_valid_order_index,
            CASE WHEN i = 9 THEN NULL ELSE i IN (2, 10) END is_recurring_subscription_order,
            FALSE is_first_subscription_order, 'One-time' sm_order_type, NULL::varchar sm_zero_party_attribution_source,
            'google.com' sm_order_referrer_domain, '/shop' sm_order_landing_page, 'google / cpc' sm_utm_source_medium,
            'winter' sm_utm_campaign, (10 * i)::decimal(18,2) order_net_revenue FROM range(1, 11) t(i);
          CREATE TABLE tenant_sm_experimental.obt_purchase_journeys_with_mta_models AS
          SELECT 'a' sm_store_id, i purchase_sm_order_key, TIMESTAMP '2020-10-12 10:00:00' purchase_local_datetime,
            IF(purchase, 'purchase', 'visit') sm_event_name, 'ga4' source_system,
            struct_pack(marketing_channels := i = 1, ads := false, campaigns := false, ad_groups := false,
              landing_pages := true, email_sms := i = 3) sm_is_purchase_attributable_by,
            struct_pack(marketing_channel_all := NOT purchase AND i IN (1, 3)) is_valid_touch,
            struct_pack(marketing_channel := CASE WHEN purchase THEN NULL WHEN i = 1 THEN 'meta' WHEN i = 3 THEN 'email'
              WHEN i = 5 THEN 'brand_search' ELSE '(other)' END) dimension_value,
            struct_pack(event_utm_source := CASE WHEN purchase THEN NULL WHEN i = 4 THEN ' Shopify ' WHEN i = 5 THEN 'google'
                WHEN i = 6 THEN '(not set)' END,
              event_utm_medium := CASE WHEN purchase THEN NULL WHEN i = 4 THEN 'Web' WHEN i = 5 THEN 'cpc' WHEN i = 6 THEN '(not set)' END,
              event_referrer_domain := NULL::varchar) attribution_metadata
          FROM range(1, 7) t(i) CROSS JOIN (VALUES (true), (false)) rows(purchase)
          WHERE purchase OR i != 2;
        """)
        examples = query(self.db, "mta_examples", store="sm_store_id='a'")
        self.assertEqual({row["order_key"] for row in examples}, {3, 4, 5, 6, 7, 9, 10})
        self.assertEqual({r["source_system"] for r in examples}, {"Ga4", None})
        self.assertEqual({r["order_key"]: r["visit_example"] for r in examples if r["visit_example"]},
                         {4: "shopify / web", 5: "brand_search"})
        def reasons(**filters):
            return {r["reason"]: r["orders"] for r in query(self.db, "mta_reasons", store="sm_store_id='a'", **filters)}
        self.assertEqual(reasons(mta_renewals="'exclude'"), {
            "Creditable to a channel": 1, "No tracked journey": 3, "No qualifying visit": 0,
            "Email or SMS, no creditable channel": 1, "Tagged, but no channel rule matches": 1,
            "A channel the models never credit": 1, "Only untagged visits": 1})
        self.assertEqual(reasons(mta_renewals="'include'")["No qualifying visit"], 1)
        groups = [(r["reason_group"], r["reason"]) for r in query(self.db, "mta_reasons", store="sm_store_id='a'")]
        self.assertEqual([reason for group, reason in groups if group == "Not credited by design"],
                         ["Email or SMS, no creditable channel", "A channel the models never credit"])
        health = {r["dimension"]: r for r in query(self.db, "mta_health", store="sm_store_id='a'", mta_renewals="'exclude'")}
        self.assertEqual([health[k]["orders"] for k in ("All orders", "Tracked journey", "With a visit before purchase", "Marketing channel")],
                         [8, 5, 5, 1])
        self.assertEqual(health["All orders"]["revenue"], 10 + 30 + 40 + 50 + 60 + 70 + 90 + 100)
        sources = query(self.db, "mta_sources", store="sm_store_id='a'", mta_renewals="'exclude'")
        self.assertEqual([(r["source_system"], r["orders"], r["visited_share"], r["creditable_share"]) for r in sources],
                         [("Ga4", 5, 1, .2), ("No tracked journey", 3, 0, 0)])

    def test_attribution_keeps_missing_conflicting_and_duplicate_evidence(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_orders AS
          SELECT *, DATE '2020-10-12' AS order_processed_at_local_datetime FROM (VALUES
            ('one','a',true),('one','b',true),('one','c',true),('one','d',true),('one','e',false),
            ('two','a',true)) t(sm_store_id, sm_order_key, is_order_sm_valid);
          CREATE TABLE tenant_sm_transformed_v2.fct_order_attribution_signals AS
          SELECT *, TIMESTAMP '2020-10-12 15:00:00' AS order_processed_at,
            TIMESTAMP '2020-10-12 08:00:00' AS order_processed_at_local_datetime FROM (VALUES
            ('one','a',1,'Email'),('one','a',1,'Email'),('one','b',2,'Search'),
            ('one','c',1,'Search'),('one','c',1,'Email'),('two','a',1,'Paid')) t(sm_store_id, sm_order_key, sm_utm_final_source_priority, sm_marketing_channel)
        """)
        result = query(self.db, "attribution", date="selected_calendar.date = DATE '2020-10-12'",
                       store="sm_store_id = 'one'")
        self.assertEqual({r["marketing_channel"] for r in result},
                         {"Email", "No signals", "No primary channel", "Conflicting primary channels"})
        self.assertEqual({r["eligible_order_count"] for r in result}, {4})
        self.assertEqual(query(self.db, "assignment_summary", store="sm_store_id = 'one'"),
                         [{"assigned_share": .25, "placeholder_share": 0}])
        self.assertEqual(query(self.db, "assignment_summary", date="FALSE"), [])
        self.assertEqual([(r["attributed_orders"],r["share_of_orders_shown"]) for r in result], [(1,.25)]*4)
        scope = {"date": "CAST(order_processed_at_local_datetime AS DATE) = DATE '2020-10-12'", "store": "sm_store_id = 'one'"}
        self.assertEqual(query(self.db, "eligible_order_total", **scope), [{"eligible_order_count": 4}])
        self.db.execute("""INSERT INTO tenant_sm_transformed_v2.obt_orders VALUES
                        ('one','x',true,DATE '2020-10-11'),('one','x',true,DATE '2020-10-11'),
                        ('two','y',true,DATE '2020-10-11')""")
        self.assertEqual(query(self.db, "eligible_order_total", **scope), [{"eligible_order_count": 4}])

    def test_attribution_reads_signals_within_a_day_of_the_selected_local_dates(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_orders AS
          SELECT 'one' AS sm_store_id, k AS sm_order_key, true AS is_order_sm_valid, DATE '2020-10-12' AS order_processed_at_local_datetime
          FROM (VALUES ('evening'), ('morning'), ('far')) t(k);
          CREATE TABLE tenant_sm_transformed_v2.fct_order_attribution_signals AS
          SELECT 'one' AS sm_store_id, k AS sm_order_key, 1 AS sm_utm_final_source_priority, c AS sm_marketing_channel,
            ts::timestamp AS order_processed_at, local::timestamp AS order_processed_at_local_datetime
          FROM (VALUES ('evening','Email','2020-10-13 05:00:00','2020-10-12 22:00:00'),
                       ('morning','Search','2020-10-11 22:00:00','2020-10-12 08:00:00'),
                       ('far','Paid','2020-10-16 00:00:00','2020-10-12 12:00:00')) t(k, c, ts, local)
        """)
        result = query(self.db, "attribution", date="selected_calendar.date = DATE '2020-10-12'")
        self.assertEqual({r["marketing_channel"]: r["attributed_orders"] for r in result}, {"Email": 1, "Search": 1, "No signals": 1})

    def test_attribution_rolls_channels_beyond_95_into_a_last_row(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.obt_orders AS
          SELECT 'one' AS sm_store_id, i::varchar AS sm_order_key, true AS is_order_sm_valid, DATE '2020-10-12' AS order_processed_at_local_datetime
          FROM range(100) t(i);
          CREATE TABLE tenant_sm_transformed_v2.fct_order_attribution_signals AS
          SELECT 'one' AS sm_store_id, i::varchar AS sm_order_key, 1 AS sm_utm_final_source_priority,
            CASE WHEN i < 2 THEN 'Other channels' WHEN i = 99 THEN '(other)' ELSE 'Channel ' || lpad(i::varchar, 3, '0') END AS sm_marketing_channel,
            TIMESTAMP '2020-10-12 12:00:00' AS order_processed_at, TIMESTAMP '2020-10-12 12:00:00' AS order_processed_at_local_datetime
          FROM range(100) t(i)
        """)
        result = query(self.db, "attribution", date="selected_calendar.date = DATE '2020-10-12'")
        self.assertEqual({r["placeholder_share"] for r in result}, {.01})
        self.assertEqual(query(self.db, "assignment_summary"), [{"assigned_share": 1, "placeholder_share": .01}])
        self.assertEqual({r["assigned_share"] for r in result}, {1.0})
        self.assertIn("(other)", {r["marketing_channel"] for r in result})
        self.assertEqual(len(result), 96)
        self.assertEqual((result[0]["marketing_channel"], result[0]["attributed_orders"]), ("Other channels", 2))
        self.assertEqual((result[-1]["marketing_channel"], result[-1]["attributed_orders"]), ("All other channels", 4))
        self.assertEqual(sum(r["attributed_orders"] for r in result), 100)

    def test_sparse_periods_use_the_requested_dates_and_preserve_zero(self):
        self.db.execute("""
            CREATE TABLE tenant_sm_transformed_v2.obt_orders AS SELECT 'a' sm_store_id,
                order_key sm_order_key, true is_order_sm_valid, day::date order_processed_at_local_datetime
            FROM (VALUES ('only current','2020-10-15'),('prior one','2020-09-03'),
                         ('prior two','2020-09-04')) orders(order_key, day);
            CREATE TABLE tenant_sm_transformed_v2.rpt_subscriptions_performance_daily AS
                SELECT 'a' sm_store_id, day::date date, 50 subscriptions_active, 1 subscriptions_new,
                    0 subscriptions_cancelled, 0 subscriptions_cancelled_passive
                FROM generate_series(DATE '2020-09-03', DATE '2020-10-27', INTERVAL 1 DAY) dates(day)
        """)
        orders = "CAST(order_processed_at_local_datetime AS DATE) BETWEEN DATE '2020-10-01' AND DATE '2020-10-28'"
        self.assertEqual(query(self.db, "eligible_order_total", date=orders), [{"eligible_order_count": 1}])
        self.db.execute("UPDATE tenant_sm_transformed_v2.obt_orders SET is_order_sm_valid=false WHERE sm_order_key='only current'")
        self.assertEqual(query(self.db, "eligible_order_total", date=orders), [{"eligible_order_count": 0}])
        self.assertEqual(query(self.db, "eligible_order_total", date="TRUE"), [{"eligible_order_count": 2}])
        dates = "selected_calendar.date BETWEEN DATE '2020-10-01' AND DATE '2020-10-28'"
        starts = query(self.db, "subscription_period_comparison", date=dates)[0]
        # A closed period keeps its requested end: the day without rows is missing, so no prior count or closing.
        self.assertEqual((starts["selected_count"], starts["selected_dates"], starts["prior_count"]),
                         (27, "2020-10-01 – 2020-10-28 · 1 day missing, totals incomplete", None))
        self.assertIsNone(query(self.db, "subscription_movement", date=dates)[0]["closing_active"])
        # In progress, it ends on the latest published day and compares and closes like for like.
        clock = "2020-10-29T12:00:00Z"
        current = query(self.db, "subscription_period_comparison", clock=clock, date=dates)[0]
        self.assertEqual((current["selected_count"], current["selected_dates"], current["prior_count"]),
                         (27, "2020-10-01 – 2020-10-27", 27))
        self.assertEqual(query(self.db, "subscription_movement", clock=clock, date=dates)[0]["closing_active"], 50)

    def test_partial_backlog_observations_do_not_lower_totals(self):
        self.db.execute("""
          CREATE TABLE tenant_sm_transformed_v2.rpt_support_backlog_daily AS
          SELECT sm_store_id, source_system, day::date snapshot_date, day::timestamp observed_at, open_count
          FROM (VALUES ('a','gorgias','2020-10-12',2),('a','richpanel','2020-10-12',5),
                       ('a','gorgias','2020-10-13',0),('b','gorgias','2020-10-12',1))
                       o(sm_store_id,source_system,day,open_count);
          CREATE TABLE tenant_sm_transformed_v2.rpt_fulfillment_backlog_daily AS
          SELECT * EXCLUDE(source_system) FROM tenant_sm_transformed_v2.rpt_support_backlog_daily
          WHERE source_system='gorgias'
        """)
        dates = "snapshot_date BETWEEN DATE '2020-10-12' AND DATE '2020-10-13'"
        for key, expected in [("support_history", [(None,1,3),(8,3,3)]),
                              ("fulfillment_history", [(None,1,2),(3,2,2)])]:
            rows = query(self.db,key,date=dates)
            self.assertEqual([(r["open_count"],r["observed_sources"],r["period_sources"]) for r in rows],expected)
        single = query(self.db,"fulfillment_history",date=dates,store="sm_store_id='a'")
        self.assertEqual([r["open_count"] for r in single],[0,2])

    def test_data_availability_lists_every_source_with_a_next_action(self):
        from urllib.parse import parse_qs, urlsplit
        self.db.execute("""
          CREATE SCHEMA tenant_sm_metadata;
          CREATE TABLE tenant_sm_metadata.dim_data_dictionary AS
          SELECT * FROM (VALUES
            ('store /+&', 'obt_subscriptions', false, 'tenant_sm_transformed_v2'),
            ('store /+&', 'obt_inventory_positions', true, 'tenant_sm_transformed_v2'),
            ('store /+&', 'rpt_shopify_order_fulfillment', false, 'tenant_sm_transformed_v2'),
            ('store /+&', 'rpt_shopify_order_fulfillment', null, 'tenant_sm_transformed_v2'),
            ('store /+&', 'rpt_fulfillment_backlog_daily', false, 'tenant_sm_transformed_v2'),
            ('store /+&', 'obt_purchase_journeys_with_mta_models', true, 'tenant_sm_experimental'),
            ('store /+&', 'obt_order_lines', true, 'tenant_sm_experimental')
          ) t(sm_store_id, table_name, table_has_data, dataset_name)
        """)
        rows = query(self.db, "module_availability")
        by_table = {r["table_name"]: r for r in rows}
        # Every source a dashboard reads has a row, published or not.
        self.assertEqual((len(rows), len(by_table), {r["sm_store_id"] for r in rows}), (21, 21, {"store /+&"}))
        self.assertEqual({t: by_table[t]["availability"] for t in ["obt_subscriptions", "obt_inventory_positions",
                          "rpt_shopify_order_fulfillment", "rpt_fulfillment_backlog_daily", "obt_purchase_journeys_with_mta_models",
                          "obt_order_lines", "obt_orders"]},
                         {"obt_subscriptions": "Needs data", "obt_inventory_positions": "Available",
                          "rpt_shopify_order_fulfillment": "Unknown", "rpt_fulfillment_backlog_daily": "Awaiting observations",
                          "obt_purchase_journeys_with_mta_models": "Available", "obt_order_lines": "Not published",
                          "obt_orders": "Not published"})
        # Sources that need an action come first, then unknown ones.
        order = [0 if r["availability"] in ("Needs data", "Not published") else 1 if r["availability"] == "Unknown" else 2 for r in rows]
        self.assertEqual(order, sorted(order))
        actions = [r for r in rows if r["connect_action"]]
        self.assertEqual(sorted(r["connect_action"] for r in actions),
                         ["Connect your ad platforms", "Connect your help desk", "Connect your store", "Connect your subscription platform"])
        target = urlsplit(actions[0]["connector_url"])
        self.assertEqual((target.scheme, target.netloc, target.path), ("https", "urchin.sourcemedium.com", "/app/store-sources"))
        self.assertEqual(parse_qs(target.query), {"store": ["store /+&"]})
        subscriptions = by_table["rpt_subscription_signup_cohort_retention"]
        self.assertEqual(subscriptions["status_detail"], "Not published · Connect your subscription platform")
        self.assertEqual((by_table["obt_subscriptions"]["connect_action"], by_table["obt_subscriptions"]["status_detail"]),
                         (None, "Needs data"))
        # Each tab lists its own sources, and keeps the connector action for its first missing source.
        fulfillment = query(self.db, "fulfillment_source_coverage")
        self.assertEqual({r["table_name"]: r["status_detail"] for r in fulfillment},
                         {"rpt_shopify_order_fulfillment": "Unknown", "rpt_fulfillment_backlog_daily": "Awaiting first snapshot"})
        subscription_tab = query(self.db, "subscriptions_source_coverage")
        self.assertEqual([r["connect_action"] for r in subscription_tab if r["connector_url"]], ["Connect your subscription platform"])
        # With no store in scope, every source says it is not published and links to the workspace.
        absent = query(self.db, "attribution_source_coverage", store="sm_store_id = 'absent'")
        self.assertEqual({(r["sm_store_id"], r["availability"]) for r in absent}, {(None, "Not published")})
        self.assertEqual({r["connector_url"] for r in absent if r["connect_action"]}, {"https://urchin.sourcemedium.com/app"})
        for row in (by_table["obt_inventory_positions"], by_table["rpt_shopify_order_fulfillment"]):
            self.assertIsNone(row["connect_action"])
            self.assertIsNone(row["connector_url"])


    def test_data_health_lists_every_source_by_its_oldest_store(self):
        self.db.execute("""
          CREATE SCHEMA IF NOT EXISTS tenant_sm_metadata;
          CREATE TABLE tenant_sm_metadata.dim_data_dictionary AS
          SELECT store AS sm_store_id, dataset AS dataset_name, name AS table_name, latest::date AS table_last_data_date,
            fresh AS table_has_fresh_data_14d, 'About ' || name AS table_description
          FROM (VALUES ('a', 'tenant_sm_transformed_v2', 'rpt_executive_summary_daily', '2020-10-13', true),
                       ('b', 'tenant_sm_transformed_v2', 'rpt_executive_summary_daily', '2020-09-01', false),
                       ('a', 'tenant_sm_transformed_v2', 'dim_stores', '2020-10-13', true),
                       ('a', 'elsewhere', 'obt_orders', '2020-10-13', true)) t(store, dataset, name, latest, fresh)
        """)
        def health(**filters):
            rows = query(self.db, "data_health", **filters)
            return rows, {r["source_table"]: (r["latest_data_date"] and str(r["latest_data_date"])[:10], r["fresh_within_14_days"])
                          for r in rows}

        rows, tables = health()
        # Several stores: a table is as old as its oldest store, and fresh only when every store is.
        self.assertEqual((tables["rpt_executive_summary_daily"], tables["dim_stores"]),
                         (("2020-09-01", False), ("2020-10-13", True)))
        # Every table the dashboards read is listed; one without a dictionary row in its dataset comes first, undated.
        self.assertEqual(tables["obt_orders"], (None, None))
        self.assertGreater(len(rows), 7)
        self.assertEqual(rows[0]["latest_data_date"], None)
        self.assertEqual([r["source_table"] for r in rows if r["latest_data_date"]][:2], ["rpt_executive_summary_daily", "dim_stores"])
        _, store = health(store="sm_store_id = 'a'")
        self.assertEqual(store["rpt_executive_summary_daily"], ("2020-10-13", True))

    def test_start_here_returns_exactly_its_presets_in_order(self):
        literal = {key: card for key, card in cards.items() if "presets" in card}
        self.assertEqual(set(literal), {
            "start_summary", "start_performance", "start_paid", "start_creatives", "start_product",
            "start_retention", "start_geography", "start_stores", "start_subscriptions", "start_inventory",
            "start_fulfillment", "start_customer_service", "start_attribution",
        })
        for key, card in literal.items():
            with self.subTest(question=key):
                self.assertEqual(query(self.db, key), card["presets"])

    def test_installed_table_settings_and_capture_fields(self):
        for key, card in cards.items():
            with self.subTest(question=key):
                tree = statement(key, projection_only=True)
                if "*" in tree.named_selects:
                    # Expand stars from the actual CTEs, including BigQuery EXCEPT columns.
                    tree = qualify(tree, dialect="bigquery", validate_qualify_columns=False)
                columns = tree.named_selects
                if key == "paid_campaign":
                    self.assertEqual(card["fixture"], columns)
                projection = set(columns)
                self.assertFalse(set(card["configured"]) - projection, f"{key}: table setting outside final projection")
                self.assertEqual(set(card["fixture"]), projection, f"{key}: fixture differs from final projection")


class PeriodCover(unittest.TestCase):
    """period_cover keeps every day periods puts in the selection or a comparison, whatever the
    selection and comparisons, so the partitions it prunes never hold one of their rows."""
    include = staticmethod(lambda name: (ROOT / "foundation/sql/include" / f"{name}.sql").read_text())

    def setUp(self):
        self.db = duckdb.connect()
        self.addCleanup(self.db.close)
        self.db.execute(SAFE_DATE)

    def dropped(self, requested, selected, compare, compare2, clock=None):
        """The days of each period the cover leaves out. `requested` is the Date filter, which the
        cover reads; `selected` is the period periods compares, the requested one or, in progress,
        shorter. A clock day puts a period ending within two days of it in progress."""
        today = metabase_today(clock and f"{clock}T12:00:00Z")
        sql = (f"WITH reporting_today AS (SELECT DATE '{today}' AS date),\n"
               f"selected AS (SELECT DATE '{selected[0]}' AS start_date, DATE '{selected[1]}' AS end_date,"
               " FALSE AS has_gaps),\n" + self.include("periods") + "\n"
               "kept AS (SELECT position, day, WITH(source_date AS day,\n" + self.include("period_cover") + ") AS kept\n"
               "  FROM periods, UNNEST(GENERATE_DATE_ARRAY(start_date, end_date)) AS day)\n"
               "SELECT position, day FROM kept WHERE kept IS NOT TRUE ORDER BY position, day")
        variables = {"date": f"selected_calendar.date BETWEEN DATE '{requested[0]}' AND DATE '{requested[1]}'",
                     "compare": compare, "compare2": compare2}
        sql = re.sub(r"\{\{(\w+)\}\}", lambda tag: variables[tag[1]], sql).replace("REPORTING_TIME_ZONE", "UTC")
        rows = run(self.db, parse_one(inline_with_expressions(sql), read="bigquery"),
                   clock=clock and f"{clock}T12:00:00Z")
        return [(row["position"], str(row["day"])[:10]) for row in rows]

    def test_last_year_for_a_range_starting_on_leap_day(self):
        selected = (date(2024, 2, 29), date(2024, 3, 1))
        self.assertEqual(self.dropped(selected, selected, "'previous'", "'last_year'"), [])

    def test_the_cover_keeps_every_period_day(self):
        day = timedelta(days=1)
        cases = []
        # Rolling selections: every length to 80 days, and each side of the cover's doubling steps.
        start = date(2023, 3, 10)
        for days in [*range(1, 81), *(2 ** power + step for power in range(7, 14) for step in (-1, 0, 1)), 365, 366, 400, 730]:
            cases.append(((start, start + (days - 1) * day), None))
        # Calendar periods in a leap year and the year after it: whole, to date (ending two days before
        # the clock), and still in progress (requested whole, compared through yesterday).
        for year in (2024, 2025):
            for month in range(1, 13):
                first = date(year, month, 1)
                last = (first + 32 * day).replace(day=1) - day
                cases += [((first, last), None), ((first, first + 14 * day), first + 16 * day), ((first, last), first + 16 * day)]
            for quarter in (1, 4, 7, 10):
                first = date(year, quarter, 1)
                last = (first + 95 * day).replace(day=1) - day
                cases += [((first, last), None), ((first, first + 40 * day), first + 42 * day), ((first, last), first + 42 * day)]
            whole = (date(year, 1, 1), date(year, 12, 31))
            cases += [(whole, None), ((whole[0], date(year, 2, 28)), date(year, 3, 2)), (whole, date(year, 3, 2))]
        cases += [((date(2024, 2, 29), date(2024, 2, 29)), None), ((date(2025, 3, 31), date(2025, 3, 31)), None),
                  ((start, start + 27 * day), start + 25 * day)]
        for requested, clock in cases:
            # A period in progress ends yesterday, short of its requested end (selected_period).
            selected = (requested[0], min(requested[1], clock - day)) if clock else requested
            for compare, compare2 in (("'previous'", "'weekday'"), ("'year'", "'last_year'")):
                with self.subTest(requested=requested, clock=clock, compare=compare, compare2=compare2):
                    self.assertEqual(self.dropped(requested, selected, compare, compare2, clock), [])

    def test_the_cover_leaves_out_days_no_period_can_reach(self):
        # Without this, a cover that kept every day would pass the test above and prune nothing.
        sql = ("SELECT day, WITH(source_date AS day,\n" + self.include("period_cover") + ") AS kept\n"
               "FROM UNNEST([DATE '2023-03-09', DATE '2023-02-09', DATE '2022-06-01', DATE '2020-03-10']) AS day")
        sql = sql.replace("{{date}}", "selected_calendar.date BETWEEN DATE '2023-03-10' AND DATE '2023-04-06'")
        kept = {str(row["day"])[:10]: row["kept"] for row in run(self.db, parse_one(inline_with_expressions(sql), read="bigquery"))}
        # 28 days keep the 28 before them and leave out a far earlier year.
        self.assertEqual(kept, {"2023-03-09": True, "2023-02-09": True, "2022-06-01": False, "2020-03-10": False})


class LocalDayCover(unittest.TestCase):
    """local_day_cover keeps every UTC day a selected store-local day can fall on, so the partitions it
    prunes never hold one of its records, and leaves out the rest."""

    def test_the_cover_keeps_the_utc_days_either_side_and_no_other(self):
        db = duckdb.connect()
        self.addCleanup(db.close)
        sql = ("SELECT day, WITH(source_date AS day,\n" + (ROOT / "foundation/sql/include/local_day_cover.sql").read_text()
               + ") AS kept\nFROM UNNEST(GENERATE_DATE_ARRAY(DATE '2023-03-07', DATE '2023-03-13')) AS day")
        sql = sql.replace("{{date}}", "selected_calendar.date BETWEEN DATE '2023-03-09' AND DATE '2023-03-10'")
        kept = {str(row["day"])[:10]: row["kept"] for row in run(db, parse_one(inline_with_expressions(sql), read="bigquery"))}
        self.assertEqual(kept, {"2023-03-07": False, "2023-03-08": True, "2023-03-09": True, "2023-03-10": True,
                                "2023-03-11": True, "2023-03-12": False, "2023-03-13": False})


# The columns BigQuery can skip a history table's data by, as reporting_queries lays each out: a
# partitioned table's partition column, or the columns after the store an unpartitioned table is
# clustered by. Clustering a partitioned table skips nothing here: a customer's monthly partitions are
# far under the 64 MB BigQuery needs before clustering prunes. A read bounds one of them or reads the
# whole history. A table not listed holds current state (stores, inventory positions, creative assets,
# the data dictionary), or is too small to bound: rpt_subscriptions_performance_daily holds under 1 MB
# on every warehouse (2026-12-15), and BigQuery bills a query at least 10 MB.
BOUNDS = {
    "dim_subscriptions": {"subscription_created_at"},
    "fct_order_attribution_signals": {"order_processed_at"},
    "obt_customer_support_tickets": {"ticket_created_at"},
    "obt_customer_support_ticket_messages": {"message_created_at"},
    "obt_order_lines": {"order_processed_at_local_datetime"},
    "obt_orders": {"order_processed_at_local_datetime"},
    "obt_purchase_journeys_with_mta_models": {"purchase_local_datetime"},
    "obt_subscription_charges": {"charge_created_at"},
    "obt_subscriptions": {"subscription_created_at"},
    "rpt_ad_performance_daily": {"date"},
    "rpt_executive_summary_daily": {"date"},
    "rpt_fulfillment_backlog_daily": {"snapshot_date"},
    "rpt_subscription_signup_cohort_retention": {"cohort_month"},
    "rpt_support_backlog_daily": {"snapshot_date"},
    "rpt_shopify_order_fulfillment": {"order_fulfillment_status", "order_created_at"},
    "rpt_cohort_ltv_by_first_valid_purchase_attribute_no_product_filters":
        {"acquisition_order_filter_dimension", "sm_order_line_type", "cohort_month"},
}


def unbounded_reads(key):
    """The history tables a card reads with no bound BigQuery can prune by: a comparison of the
    bounding column (or a column a subquery derives from it) with constants, in the condition that
    joins the table or in the WHERE of the SELECT that reads it or of one wrapping it as a subquery."""
    card = cards[key]
    aliases = card["aliases"]
    target = aliases.get("date") or (card["dateColumn"] and f"DATE(`{card['dateColumn']}`)")
    variables = {"store": "sm_store_id = 'a'", **({"date": f"{target} BETWEEN DATE '2026-11-17' AND DATE '2026-12-14'"} if target else {}),
                 **({"today": f"{aliases['today']} = DATE '2026-12-15'"} if "today" in aliases else {})}
    sql = re.sub(r"\[\[(.*?)\]\]", lambda block: block[1] if all(
        name in variables for name in re.findall(r"\{\{(\w+)\}\}", block[1])) else "", card["query"], flags=re.S)
    sql = re.sub(r"\{\{(\w+)\}\}", lambda tag: variables.get(tag[1], "NULL"), sql)
    tree = parse_one(inline_with_expressions(sql), read="bigquery")

    def constant(node):
        return not node.find(exp.Subquery, exp.Select, exp.Column)

    def bounds(condition, columns):
        if isinstance(condition, exp.Paren):
            return bounds(condition.this, columns)
        if isinstance(condition, exp.And):
            return bounds(condition.left, columns) or bounds(condition.right, columns)
        if isinstance(condition, exp.Or):
            return bounds(condition.left, columns) and bounds(condition.right, columns)
        subject = lambda node: any(column.name in columns for column in node.find_all(exp.Column))
        if isinstance(condition, exp.Between):
            return subject(condition.this) and constant(condition.args["low"]) and constant(condition.args["high"])
        # The rows with no value sit in one partition of their own.
        if isinstance(condition, exp.Is) and isinstance(condition.expression, exp.Null):
            return subject(condition.this)
        # A list of values bounds; a subquery is planned with the read and does not.
        if isinstance(condition, exp.In):
            return (not condition.args.get("query") and bool(condition.expressions) and subject(condition.this)
                    and all(constant(value) for value in condition.expressions))
        if isinstance(condition, (exp.EQ, exp.GT, exp.GTE, exp.LT, exp.LTE)):
            return (subject(condition.left) and constant(condition.right)) or (subject(condition.right) and constant(condition.left))
        return False

    def narrow(select, columns):
        # A read of the table alone that names only the store and bounding columns (a store's first or
        # latest day, or whether it has a record) reads those one or two columns of every row: a few
        # percent of the table. BigQuery bills each read of a table by its own columns and bounds, so it
        # leaves the question's other reads bounded.
        return (not select.args.get("joins") and not select.find(exp.Star)
                and {column.name for column in select.find_all(exp.Column)} <= {"sm_store_id", *columns})

    unbounded = set()
    for table in tree.find_all(exp.Table):
        columns = BOUNDS.get(table.name)
        if not columns:
            continue
        if isinstance(table.parent, exp.Join) and table.parent.args.get("on") is not None and bounds(table.parent.args["on"], columns):
            continue
        select = table.find_ancestor(exp.Select)
        if narrow(select, columns):
            continue
        while select is not None:
            where = select.args.get("where")
            if where is not None and bounds(where.this, columns):
                break
            # A wrapping query bounds the same rows through the names this one projects them as, unless
            # this one computes a window: BigQuery reads every row the window spans before the filter.
            if not isinstance(select.parent, exp.Subquery) or select.find(exp.Window):
                select = None
                break
            columns = {projection.alias_or_name for projection in select.expressions
                       if not isinstance(projection, exp.Star) and any(
                           column.name in columns for column in projection.find_all(exp.Column))} | (
                columns if any(isinstance(projection, exp.Star) for projection in select.expressions) else set())
            select = select.parent.find_ancestor(exp.Select)
        if select is None:
            unbounded.add(table.name)
    return unbounded


class BoundedReads(unittest.TestCase):
    # The questions that read every partition of a history table, each for a reason the Date filter
    # cannot bound: current state (open tickets, failed and queued charges, active subscriptions),
    # events by another date (tickets closed, charges processed, subscriptions ended, any time after
    # creation), subscriber cohorts, and facts about a store or creative: its latest records (Shopify's
    # sync time, the data cutoff a wait runs to), and a creative's first spend and latest format,
    # looked for in the year before the selection. Only a value worked out before the query (a script)
    # or a table laid out for them bounds these; a script would stop questions being built on them, so
    # SourceMedium plans the tables (smstack specs/26q4/dashboard-state-tables-spec.md). A read of only
    # the store and day columns (a store's first day of data, or whether it has a record) is not listed:
    # see narrow() in unbounded_reads. The list is exact: a new full read fails here, and so does a
    # listed read that becomes bounded until it leaves.
    WHOLE_HISTORY_READS = {
        "billing_queue": ["obt_subscription_charges"], "billing_totals": ["obt_subscription_charges"],
        "collections": ["obt_subscription_charges"], "first_renewal": ["obt_subscription_charges"],
        "cohort_value": ["obt_subscription_charges", "obt_subscriptions"], "cancel_reasons": ["obt_subscriptions"],
        "mrr_exposure": ["dim_subscriptions"], "renewal_stock": ["dim_subscriptions", "obt_subscriptions"],
        "customer_service": ["obt_customer_support_tickets"], "service_age": ["obt_customer_support_tickets"],
        "service_age_total": ["obt_customer_support_tickets"], "support_summary": ["obt_customer_support_tickets"],
        "closed_tickets": ["obt_customer_support_tickets"],
        "service_quality": ["obt_customer_support_ticket_messages", "obt_customer_support_tickets"],
        "shopify_updates": ["rpt_shopify_order_fulfillment"],
        "first_reply": ["obt_customer_support_ticket_messages", "obt_customer_support_tickets"],
        "shipping_speed": ["rpt_shopify_order_fulfillment"], "shipping_speed_trend": ["rpt_shopify_order_fulfillment"],
        **{key: ["rpt_ad_performance_daily"] for key in (
            "creatives", "creative_totals", "creative_roas", "creative_count", "creative_new", "creative_formats",
            "creative_launches")},
    }

    def test_every_card_bounds_its_history_reads(self):
        found = {key: sorted(tables) for key in cards if "presets" not in cards[key] and (tables := unbounded_reads(key))}
        self.maxDiff = None
        self.assertEqual(found, self.WHOLE_HISTORY_READS)


if __name__ == "__main__":
    unittest.main()
