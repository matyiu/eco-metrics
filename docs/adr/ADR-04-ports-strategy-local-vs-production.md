# ADR-04: Ports, Strategy Pattern, and Dependency Inversion

## Status
Accepted

## Context
The platform must run 100% locally while staying ready to swap cloud adapters (event streams, carbon intensity providers with SLAs, GeoIP lookups, serverless cron triggers) without touching domain code. `PrimaryDB` (MongoDB) and `HotStore` / `IngestionCache` (Redis) use the same engines locally and in production to leverage native operations from [ADR-01](ADR-01-unified-ingestion-idempotency.md), [ADR-02](ADR-02-exact-structures-cardinality.md), and [ADR-03](ADR-03-on-read-emissions-calculation.md), but coupling domain services directly to drivers hurts testability.

## Decision
Combine the **Strategy Pattern** for swappable infrastructure with **Dependency Inversion (DIP)** for persistence and caching:

- **Multi-strategy ports (selected via environment variables at startup):**
  - `EventStreamPort`: Redis Streams / in-memory locally → Azure Event Hubs / Kafka in production (`EVENT_STREAM_DRIVER`).
  - `CarbonIntensityPort`: static seed (default) / optional Electricity Maps adapter → SLA provider in production (`CARBON_PROVIDER`).
  - `GeoIpPort`: mock lookup locally → local MaxMind DB or cloud service in production (`GEOIP_PROVIDER`).
  - **Decoupled jobs:** `FactorHydrator` and `DataConsolidator` are pure application services triggered locally on an interval, reusable under cron/Kubernetes/serverless schedulers.
- **DIP for `PrimaryDB`, `HotStore`, and `IngestionCache`:**
  - Single engine family across local and production (connection string swap only), but domain and application code depend solely on repository/cache interfaces—never concrete MongoDB or Redis clients.
- **Composition Root:** All driver selection and wiring happen at process startup; no `if (isLocal)` checks inside domain code.

## Consequences
- **Positive:** Domain logic stays decoupled from drivers and third-party APIs; unit tests run fast with in-memory doubles (no Docker required); moving from local to cloud is configuration-driven.
- **Trade-off:** Extra interface boilerplate for repositories backed by a single database engine, accepted in exchange for clean boundaries and fast tests.
