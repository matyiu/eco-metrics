# ADR-03: On-Read Emissions Calculation and Daily Factor Hydration

## Status
Accepted

## Context
The workload is heavily write-skewed: telemetry arrives every 5 minutes per device, while dashboard reads are relatively infrequent. Computing `kgCO₂e` and radioactive waste during ingestion would couple the pipeline to external APIs, invite cache-miss stampedes, and complicate recalculation when monthly factors transition from `provisional` to `final`.

## Decision
Separate raw activity accumulation from environmental impact math:

- **Ingestion (`TelemetryProcessor`):** Stores only base quantities (`kWh`, active/AFK seconds, printed pages) partitioned by `(deviceId, month, countryCode)`. It never calls external carbon APIs.
- **Hydration (`FactorHydrator`):** Runs daily to persist country emission factors in `PrimaryDB` via `CarbonIntensityPort` (defaulting to the static seed, with an optional Electricity Maps adapter—see [product.md](../product.md#location-resolution--privacy-anti-vpn)).
- **Read (`eco-api`):** Computes emissions and exact Top 100 rankings on the fly using `PrimaryDB` aggregation pipelines indexed on `(clientId, month)` with the tenant's active factor map injected in memory (no `$lookup`).

Materialized views and probabilistic structures were rejected to avoid stale rankings, small-fleet errors, and extra operational complexity.

## Consequences
- **Positive:** Ingestion has zero external API dependencies; factor updates and month-end closes take effect immediately without reprocessing historical telemetry; results are 100% exact.
- **Trade-off & scaling path:** Above ~100,000 devices per tenant, on-the-fly aggregation will put load on `PrimaryDB`. When that scale is needed, add read-through caching in `HotStore` with a 30–60 minute TTL. Single tenants with millions of devices are out of scope (such organizations partition across multiple tenants).
