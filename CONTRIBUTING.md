# Contributing

Keep the template small: a customer must be able to read `foundation/`, change
a question and install it without learning the engine.

## Development

```sh
node --test tests/sql.test.mjs   # one test file, while editing
node scripts/check.mjs   # syntax and every test; no dependencies; once, before merge
```

The tests run the installer against a fake Metabase that behaves like v0.64.1
(typed field references on read, server-owned entity IDs). They cover planning,
apply, resume after interruption, conflicts and the SQL contract below.

## Metric definitions

`contracts/dashboard-metrics-v1/definitions.json` is reporting_queries'
published snapshot, vendored byte for byte (the smstack workspace checks the
pair). When it changes, copy the new file and run the check: `tests/sql.test.mjs`
fails until every mapped SQL output and `VALID_SALES_CHANNELS` match it.

## Compile and run the SQL against BigQuery

With access to SourceMedium's demo warehouse (never a customer's):

```sh
node scripts/verify-sql.mjs --project sm-democo --dataset sm_transformed_v2 \
  --metadata-dataset sm_metadata --store democo --from 2026-09-11 --to 2026-10-10   # dry run, free
node scripts/verify-sql.mjs ... --run --max-bytes 2147483648   # bounded execution
node scripts/verify-sql.mjs ... --run --set compare=year --set grain=week --set country=US
```

It expands each question's filters the way Metabase does and never prints rows.
Every filter takes its default; `--set` gives one another value, and optional
filters stay unset unless set.

## Live Metabase check

Before a release, install into a disposable Metabase of each supported version
on the demo warehouse: plan, apply, open every tab, then confirm a second plan is
unchanged, and run every question and dashboard card. Give that Metabase a
Postgres application database, as Metabase Cloud and the demo have: the default
H2 database keeps a dashboard's cards in creation order and hides storage-order
differences. Also upgrade an install of the previous release, the path every
existing customer takes. The installer refuses
Metabase versions it has not been verified on (`src/snapshot.mjs`; currently
v0.64.1 and v0.65.3); widen that check only after this pass. Today (Live) reads
Metabase's cache API, verified against v0.65.3.

### Temporary DemoCo credentials

For the disposable installs above, use an existing approved test connection
when available. Otherwise, with authorization to manage temporary DemoCo
credentials:

1. Confirm the active GCP account, list service accounts in `sm-democo` with
   `gcloud iam service-accounts list`, and verify the dedicated live-test
   identity can run BigQuery jobs and read the three demo datasets. Never use
   a hosted app or backup identity. If the test identity or grants are missing,
   get separate approval for the least-privilege IAM change.
2. Inventory user-managed keys with `gcloud iam service-accounts keys list`.
   A listed key cannot be downloaded again. Delete a previous test key only
   when its exact ID is tied to a finished run and no consumer still needs it.
   Preserve keys of uncertain ownership and report them.
3. Install exit and signal cleanup before using `gcloud iam service-accounts
   keys create` for the verified account. Use an explicit project and account,
   a private temporary directory outside the checkout, and `umask 077`.
   Track the returned key ID privately. Supply the JSON only to isolated
   loopback Metabase instances with disposable storage and no credential logs.
4. On success, failure or interruption, stop the instances, delete only the
   run's key by ID with `gcloud iam service-accounts keys delete`, remove
   local secret files and re-list keys to verify cleanup against the inventory.
   Report unresolved cleanup immediately. Never rotate a serving key for a test.

## Hosted installs

SourceMedium's hosted installs add `--ownership-map FILE` to both steps. The
map records the ID of each managed object, and the installer reads those IDs
wherever the objects are, instead of discovering ownership lines. A customer's
copy of a managed question carries the line too; with a map it is never adopted
or reported as a duplicate. A missing file is a first install. Plan records
objects an interrupted apply created (only unambiguous ones the installer's own
Metabase user made in the managed collection, or snippets with a managed name)
and saves the map before the plan; apply saves the IDs it installed. A plan is
stale once the map's revision changes. Without the option, ownership lines are
discovered as before.

Urchin's refresh to a new template release also sets `SM_METABASE_INCREMENTAL=1`
on both steps. A recorded question or snippet whose ownership line is this
install's, complete, unarchived and names the definition it would get now is
planned unchanged from that line instead of being read. Everything else is read
as before: dashboards, Live content, anything archived, incomplete, missing or
redefined, and the questions on each dashboard the plan may write. An edit to a
question the release leaves alone no longer holds the release back; the next
full plan, Urchin's daily verification, still reports it.

## Before merging

Merging to main publishes the template. Urchin follows main for hosted
Dashboards, including the public DemoCo demo. Internal workspaces are canaries,
customers follow after the soak, and plans that remove content are held.

Every hosted operation runs Urchin's provisioner template contract on the
commit it fetches, and no CI runs it, so a head that fails it fails every hosted
refresh and setup with `TEMPLATE_CONTRACT_FAILED`. Before merging, run it
against the head from Urchin's `infra/managed-metabase/provisioner`:

```sh
SM_METABASE_TEMPLATE_DIR=<template checkout> node --test template-contract.test.mjs catalog-recovery.test.mjs provision.test.mjs template-fetch.test.mjs
```

## Screenshots and data

Use only the demo warehouse in screenshots, issues and fixtures. Never commit
customer identifiers, plans, keys or tokens.

## Capture the dashboard for visual review

With Docker, Node 22+ and just installed, run `npm ci --prefix scripts/ui-capture` and
`(cd scripts/ui-capture && npx playwright install chromium)`. The installer itself has no npm dependencies.
Run `just ui-capture --out /path/to/new-packet`. Use `--routes overview,products`,
`--viewport desktop|mobile` or `--theme light|dark` for a narrower capture.

Capture boots a fresh Metabase 0.65.3 container on loopback and installs the combined dashboard
from the foundation definitions, and Today (Live) for one store as its own `live` route. Its questions return deterministic visual fixtures from the
temporary PostgreSQL fixture. Filters display their installed defaults. This checks dashboard
presentation. SQL reconciliation and filter behavior require the normal installer verification.

### Without Docker

`--runtime native` runs the same Metabase from its jar on a Java 21 with a throwaway native
PostgreSQL 17, both bound to 127.0.0.1, in a private temporary directory removed on exit. Download
`https://downloads.metabase.com/v0.65.3/metabase.jar` (SHA-256
`5230dea520f341bf60250f59e882e2cf69c958f7bed42eec05cb4b7c61cf6bf5` when this was written). Any
Java 21 works, such as Temurin's JDK unpacked in a folder of your own. `--chrome` uses your
installed Google Chrome instead of Playwright's browser download:

```sh
node scripts/ui-capture/capture.mjs --out /tmp/packet --runtime native \
  --metabase-jar ~/.local/share/sm-metabase-preview/metabase-0.65.3.jar \
  --java ~/.local/share/sm-metabase-preview/temurin-21.jdk/Contents/Home/bin/java \
  --pg-bin /opt/homebrew/opt/postgresql@17/bin --chrome --viewport desktop --theme light
```

### Preview on warehouse rows

`--bq` fills each card with its installed question's own result: the SQL `verify-sql.mjs`
compiles, run read-only through your own `bq` login for one store and the dates you give, each
query capped at `--max-bytes` (default 200 MiB) and `--max-rows` rows (default 2,000). It takes
`verify-sql.mjs`'s `--project`, `--dataset`, `--metadata-dataset`, `--experimental-dataset`,
`--store`, `--from`, `--to`, `--channel`, `--set` and `--only`, and the Date filter shows that range.
With `--only`, the questions it names read the warehouse and every other card keeps its synthetic rows:

```sh
node scripts/ui-capture/capture.mjs --out /tmp/packet --runtime native ... \
  --bq --project sm-democo --dataset sm_transformed_v2 --store democo \
  --from 2026-11-01 --to 2026-11-30 --routes attribution-health,model-analysis \
  --only mta_health,mta_sources,mta_model_totals,mta_depth,mta_models
```

Use it to design against real numbers. The rows are kept in memory and in the preview's own
database, removed on exit, and the packet is a local folder. Use the demo warehouse by default.
A maintainer authorized to read a customer's warehouse may preview it the same way, read-only,
with no service-account keys or IAM changes; keep that packet on your machine and never put its
screenshots or numbers in an issue or pull request (see Screenshots and data).

Run `uv run --script tests/test_installed_sql.py` to check the installed questions on synthetic
warehouse rows. This CI job expands the installer's metric snippets and uses SQLGlot and DuckDB
locally. It checks period ordering and comparison values, plus table settings and capture fields
against every installed question's final projection. The BigQuery verification above covers the
warehouse dialect and deployed schema.
