# ADR-01: Unified Ingestion, Edge Protection, and Batch Idempotency

## Status
Accepted

## Context
Devices send a single `TelemetryEvent` every 5 minutes containing both energy and printing metrics. Processing events in batches (e.g., ~100 events) pre-aggregated in RAM cuts round-trips to `HotStore`. However, increment operations (`HINCRBY` / `HINCRBYFLOAT`) are not idempotent: an agent retry or worker crash before committing the `EventStream` checkpoint would double-count consumption and waste stream bandwidth in cloud deployments.

## Decision
Keep a unified input contract and apply two-stage batch idempotency:

- **Single logical consumer:** One consumer type (`TelemetryProcessor`, horizontally scalable via consumer groups) handles energy and printing together. Internal fan-out is avoided to keep the pipeline simple.
- **Edge protection (`IngestionCache`):** `IngestionGateway` enforces burst-tolerant rate limiting so reconnecting laptops can drain queued events, and drops obvious retries before publishing to `EventStream`.
- **Batch idempotency in `HotStore`:** For each batch, `TelemetryProcessor` runs **one** `MGET` checking `dedupe:{deviceId}:{win5m}` (computed from **event time**, not server clock). It discards duplicates (including repeats inside the same batch), pre-aggregates new events in RAM, and commits increments plus `SET EX` dedupe keys (TTL **1–2 hours**, `TELEMETRY_DEDUPE_TTL_SECONDS`) in **one atomic transaction** (`MULTI/EXEC` or Lua) before acknowledging the `EventStream` offset.

Manual partition-offset management and 24-hour dedupe TTLs were rejected due to operational complexity and excessive RAM usage.

## Consequences
- **Positive:** Only 2 round-trips to `HotStore` per batch; crashing between the atomic write and stream ack is safe on retry; bounded memory (~600 KB in small demos, ~120 MB at 100k devices with a 1-hour TTL).
- **Trade-off:** A duplicate arriving after the 1–2 hour TTL expires will be processed again (acceptable for trend metrics). `EventStream` must also partition by `deviceId` to prevent races across replicas.
