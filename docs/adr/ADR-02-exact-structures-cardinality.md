# ADR-02: Exact Top 100 Structures, Cardinality Control, and Periodic Flush

## Status
Accepted

## Context
Top 100 device rankings require **exact** numbers rather than probabilistic sketches, and emissions are calculated on read ([ADR-03](ADR-03-on-read-emissions-calculation.md)). Storing `device × day` granularity explodes storage cardinality, yet the Energy view still needs daily client-level totals for its chart and normalized trend. Maintaining two read paths (`HotStore` for the current month and `PrimaryDB` for history) also complicates multi-country sorting.

## Decision
Separate the hot write buffer from a single unified read model:

- **`HotStore` (Redis Hashes only):** Acts strictly as a fast write buffer (`HINCRBY` / `HINCRBYFLOAT` for `kWh`, seconds, and pages) plus idempotency keys. Sorted sets (`ZSET`) were rejected because ordering by `kWh` does not match ordering by `kgCO₂e` across multi-country fleets.
- **`PrimaryDB` (controlled cardinality):**
  - **Devices (monthly):** 1 document per `(clientId, month, deviceId)` with an embedded `byCountry` map (`cpuKwh`, `displayKwh`, `afkKwh`). Avoids duplicating metadata when a laptop travels and avoids `$group` stages for Top 100 queries.
  - **Daily energy (per tenant):** 1 document per `(clientId, date)` with embedded `kwhByCountry` (~30 docs/month per tenant) powering the daily chart and normalized trend.
  - **Printers and users (monthly):** 1 document per `(clientId, month, printerNameNormalized)` and 1 per `(clientId, month, deviceUser)`.
- **Periodic flush and single read path:** `DataConsolidator` flushes deltas from `HotStore` to `PrimaryDB` every **15–60 minutes** (configurable via `CONSOLIDATOR_INTERVAL_SECONDS`). `eco-api` serves **100% of queries from `PrimaryDB`**.

Hybrid reads (`HotStore` + `PrimaryDB`) and nightly-only flushes were rejected to keep the read layer simple and avoid empty dashboards on the 1st of the month.

## Consequences
- **Positive:** Single exact read path for current and historical months; `HotStore` isolated to writes; predictable cardinality (`1 doc/device/month` and `~30 docs/tenant/month`).
- **Trade-off:** Read freshness lags by the flush interval (15–60 minutes), which is acceptable for an environmental awareness dashboard.
