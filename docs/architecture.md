# Architecture

C4 architecture map (Levels 1–3), core domain model, and end-to-end data flow for **Eco-Metrics**. Rationale and trade-offs for individual decisions live in [adr/](adr/README.md); payload schemas, endpoints, and storage layouts live in [contracts.md](contracts.md).

## 1. System Context (C4 Level 1)

```mermaid
flowchart LR
    DashboardUser(["«actor»<br/>DashboardUser"])
    DeviceUser(["«actor»<br/>DeviceUser"])
    EcoMetrics["«system»<br/><b>Eco-Metrics</b><br/>Backend + Linux Agent"]
    OperatingSystem["«external»<br/>OperatingSystem (Linux)"]
    CarbonIntensityAPI["«external»<br/>CarbonIntensityAPI (optional)"]

    DashboardUser -->|"HTTPS: dashboard"| EcoMetrics
    DeviceUser -->|"Local UI: status & config"| EcoMetrics
    EcoMetrics -->|"OS APIs: power, display, AFK, print, sleep"| OperatingSystem
    EcoMetrics -->|"HTTPS/JSON: emission factors"| CarbonIntensityAPI
```

- **System boundary (`EcoMetrics`):** Covers both the server backend and the local Linux workstation agent.
- **External systems:** `OperatingSystem` (Linux kernel/system interfaces) and `CarbonIntensityAPI` (optional Electricity Maps adapter behind `CarbonIntensityPort`; defaults to the bundled static seed—see [product.md](product.md#location-resolution--privacy-anti-vpn)).

## 2. Containers (C4 Level 2)

```mermaid
flowchart TB
    DashboardUser(["«actor»<br/>DashboardUser"])
    DeviceUser(["«actor»<br/>DeviceUser"])
    OperatingSystem["«external»<br/>OperatingSystem (Linux)"]
    CarbonIntensityAPI["«external»<br/>CarbonIntensityAPI (optional)"]

    subgraph DeviceAgent["DeviceAgent (workstation)"]
        AgentTrayGUI["<b>AgentTrayGUI</b><br/>SNI tray + Wails dialog"]
        AgentDaemon["<b>AgentDaemon</b><br/>Go daemon (root / XDG)"]
        LocalOutbox[("<b>LocalOutbox</b><br/>bbolt + atomic JSON")]
    end

    subgraph EcoMetricsBackend["EcoMetricsBackend (server)"]
        DashboardWeb["<b>DashboardWeb</b><br/>Next.js + ECharts"]
        EcoAPI["<b>EcoAPI</b><br/>NestJS REST"]
        IngestionGateway["<b>IngestionGateway</b><br/>Fastify edge"]
        IngestionCache[("<b>IngestionCache</b><br/>Redis")]
        EventStream[("<b>EventStream</b><br/>Redis Streams")]
        TelemetryProcessor["<b>TelemetryProcessor</b><br/>Batch worker"]
        HotStore[("<b>HotStore</b><br/>Redis Hashes")]
        FactorHydrator["<b>FactorHydrator</b><br/>Daily job"]
        DataConsolidator["<b>DataConsolidator</b><br/>Flush job (15–60m)"]
        PrimaryDB[("<b>PrimaryDB</b><br/>MongoDB")]
    end

    DeviceUser -->|"UI actions"| AgentTrayGUI
    AgentTrayGUI -->|"HTTP / Unix sock"| AgentDaemon
    AgentDaemon -->|"RAPL, EDID, logind, CUPS"| OperatingSystem
    AgentDaemon -->|"write-ahead FIFO"| LocalOutbox
    AgentDaemon -->|"POST /v1/telemetry/events"| IngestionGateway

    DashboardUser -->|"HTTPS"| DashboardWeb
    DashboardWeb -->|"REST /v1/eco/*"| EcoAPI
    EcoAPI -->|"read & compute"| PrimaryDB

    IngestionGateway -->|"rate limit & dedupe"| IngestionCache
    IngestionGateway -->|"publish"| EventStream
    EventStream -->|"consume batch"| TelemetryProcessor
    TelemetryProcessor -->|"dedupe & HINCRBY"| HotStore

    FactorHydrator -->|"fetch (optional)"| CarbonIntensityAPI
    FactorHydrator -->|"upsert factors"| PrimaryDB

    HotStore -->|"flush deltas"| DataConsolidator
    DataConsolidator -->|"write rollups"| PrimaryDB
```

### Container Responsibilities

| Boundary | Container | App / Package | Role |
| :--- | :--- | :--- | :--- |
| **`DeviceAgent`** | `AgentDaemon` | `apps/eco-metrics-agent` (`ecometrics agent`) | Samples Linux probes, freezes 5-min `TelemetryEvent` v1.0 snapshots, writes ahead to `LocalOutbox`, and drains FIFO to `IngestionGateway`. Runs as `root` `systemd` service or unprivileged XDG fallback. |
| **`DeviceAgent`** | `AgentTrayGUI` | `apps/eco-metrics-agent` (`ecometrics tray` / `ui`) | Unprivileged SNI tray icon plus on-demand 3-view vanilla HTML/CSS/JS Wails dialog (`status`, `settings`, `setup`) communicating over local HTTP/UDS IPC ([ADR-10](adr/ADR-10-unified-binary-vanilla-wails-ui.md)). |
| **`DeviceAgent`** | `LocalOutbox` | `bbolt` + atomic JSON | Bounded 7-day FIFO queue (`outbox.db`, max 2,016 events), CUPS watermark, `config.json`, and `device_id` ([ADR-08](adr/ADR-08-local-outbox-bbolt-persistence.md)). |
| **Simulator** | `DeviceSimulator` | `apps/device-simulator` | Multi-country mock fleet emitter generating realistic telemetry, VPN mismatches, duplicates, and invalid payloads for local runs. |
| **`EcoMetricsBackend`** | `IngestionGateway` | `apps/ingestion-gateway` | Validates `TelemetryEvent` v1.0, drops invalid events silently with metrics/logs, enforces burst-tolerant rate limiting and edge dedupe via `IngestionCache`. |
| **`EcoMetricsBackend`** | `IngestionCache` | Redis (`redis-ingestion-cache`) | Per-device rate-limit bucket and edge dedupe keys. |
| **`EcoMetricsBackend`** | `EventStream` | `packages/event-stream` | Streaming broker behind `EventStreamPort` (Redis Streams locally; swappable via [ADR-04](adr/ADR-04-ports-strategy-local-vs-production.md)). |
| **`EcoMetricsBackend`** | `TelemetryProcessor` | `apps/telemetry-processor` | Batch consumer enforcing idempotency in `HotStore` ([ADR-01](adr/ADR-01-unified-ingestion-idempotency.md)), resolving ISO `countryCode` in-flight (anti-VPN), and accumulating raw metrics. |
| **`EcoMetricsBackend`** | `HotStore` | Redis (`redis-hot-store`) | Write buffer (Hashes only) and consumer idempotency store ([ADR-02](adr/ADR-02-exact-structures-cardinality.md)). |
| **`EcoMetricsBackend`** | `FactorHydrator` | `apps/eco-jobs` | Daily job hydrating `eco_emission_factors` via `CarbonIntensityPort` with static seed fallback ([ADR-03](adr/ADR-03-on-read-emissions-calculation.md)). |
| **`EcoMetricsBackend`** | `DataConsolidator` | `apps/eco-jobs` | Periodic job (15–60 min) atomically flushing `HotStore` deltas into `PrimaryDB`. |
| **`EcoMetricsBackend`** | `PrimaryDB` | MongoDB (`primary-db`) | Stores monthly/daily rollups, exact rankings, and emission factors. |
| **`EcoMetricsBackend`** | `EcoAPI` | `apps/eco-api` (NestJS) | Single read path from `PrimaryDB`; computes emissions and exact Top 100 rankings on read. |
| **`EcoMetricsBackend`** | `DashboardWeb` | `apps/dashboard-web` (Next.js) | Overview, Printing, Energy, and Device Detail views built with Tailwind CSS and Apache ECharts. |

## 3. `AgentDaemon` Components (C4 Level 3)

Built with the **CSP (Actor-Lite)** single-owner concurrency model in Go ([ADR-05](adr/ADR-05-csp-actor-lite-concurrency.md), [ADR-06](adr/ADR-06-daemon-runtime-go.md)):

```mermaid
flowchart TB
    AgentTrayGUI["<b>AgentTrayGUI</b><br/>tray / Wails UI"]
    OperatingSystem["«external»<br/>OperatingSystem (Linux)"]
    LocalOutbox[("<b>LocalOutbox</b><br/>bbolt outbox.db")]
    IngestionGateway["<b>IngestionGateway</b><br/>HTTP endpoint"]

    subgraph AgentDaemon["AgentDaemon (Go CSP / Actor-Lite)"]
        AgentBootstrap["<b>AgentBootstrap</b><br/>config, ID, cpuModel"]
        IPCServer["<b>IPCServer</b><br/>/v1/* Unix socket"]
        LifecycleWatcher["<b>LifecycleWatcher</b><br/>sleep & OS signals"]
        Collector["<b>Collector</b><br/>SamplingWindow owner"]
        BackgroundSender["<b>BackgroundSender</b><br/>FIFO & backoff"]
        SensorSuite["<b>SensorSuite</b><br/>4 parallel probes"]
        IngestionClient["<b>IngestionGatewayClient</b><br/>HTTP client"]
    end

    AgentTrayGUI -->|"IPC /v1/*"| IPCServer
    OperatingSystem -->|"PrepareForSleep / SIGTERM"| LifecycleWatcher

    AgentBootstrap -->|"starts"| IPCServer
    AgentBootstrap -->|"starts"| LifecycleWatcher
    AgentBootstrap -->|"starts"| Collector
    AgentBootstrap -->|"starts"| BackgroundSender

    IPCServer -->|"pause / resume / status"| Collector
    IPCServer -->|"syncNow"| BackgroundSender
    LifecycleWatcher -->|"lifecycleCh"| Collector
    LifecycleWatcher -->|"lifecycleCh"| BackgroundSender
    Collector -->|"syncNotifyCh"| BackgroundSender

    Collector -->|"sample"| SensorSuite
    SensorSuite -->|"RAPL, EDID, logind, CUPS"| OperatingSystem
    Collector -->|"append"| LocalOutbox

    LocalOutbox -->|"peek & ack"| BackgroundSender
    BackgroundSender -->|"send"| IngestionClient
    IngestionClient -->|"POST / JSON"| IngestionGateway
```

- **`AgentBootstrap`:** Composition root — loads `config.json` + env overrides, resolves `deviceId` once (*read-or-create*), probes static `cpuModel` once, opens `outbox.db`, wires channels, and starts the four loops.
- **`Collector`:** Sole owner of `AgentLifecycleState`, per-sensor `SensorHealth`, and the mutable `SamplingWindow` (`null` when paused, suspended, or stopped). Checks `lifecycleCh` with priority over ticks and status requests.
- **`BackgroundSender`:** Sole owner of retry/backoff state (`lastSyncTime`, `consecutiveFailures`, `nextRetryAt`). Drains `OutboxQueue` oldest-first and calls `ackOldest()` only on `ACCEPTED` / `DUPLICATE_ACCEPTED`.
- **`LifecycleWatcher`:** Subscribes to `systemd-logind` `PrepareForSleep` and `SIGTERM`/`SIGINT` so suspend gaps never inflate `afkSeconds`.
- **`IPCServer`:** Serves `/v1/status`, `/v1/config`, `/v1/sync`, `/v1/pause`, `/v1/stop`, and `/v1/session/activity` (tray idle handoff).

### Detailed Agent Diagrams

Exported directly from Excalidraw and Canvas (see [diagrams/README.md](diagrams/README.md)):

- **Use cases (`UC-01`–`UC-09`):** [use-case-diagram-agent.svg](diagrams/use-case-diagram-agent.svg)
- **Sampling & write-ahead outbox (`UC-02`, `UC-03`):** [activity-1-sampling-loop.svg](diagrams/activity-1-sampling-loop.svg)
- **FIFO upload & backoff (`UC-04`):** [activity-2-sending-saved-data.svg](diagrams/activity-2-sending-saved-data.svg)
- **Sleep, pause, shutdown & stop (`UC-05`, `UC-08`, `UC-09`):** [activity-3-lifecycle-events.svg](diagrams/activity-3-lifecycle-events.svg)
- **Tray menu & Wails dialog navigation:** [interface-navigation-map.svg](diagrams/interface-navigation-map.svg)
- **Full CSP class & concurrency model:** [class-diagram-agent.svg](diagrams/class-diagram-agent.svg)

## 4. Core Domain Model & Invariants

| Entity / Value Object | Identity & Granularity | Key Rule / Invariant |
| :--- | :--- | :--- |
| **`Client`** | `clientId` | Multi-tenant partition key across all keys and collections. |
| **`Device`** | `(clientId, month, deviceId)` | Energy rollups are partitioned by embedded `byCountry` so traveling laptops preserve accurate grid factors without duplicating metadata. |
| **`Display`** | Embedded value object on `Device` | Identified within a device by `model + inches`; `powerWatts: null` (estimate) vs. `0.0` (DPMS off). |
| **`Printer`** | `(clientId, month, printerNameNormalized)` | Decoupled from `Device`; tracks monthly color/B&W pages and last `DeviceUser`. |
| **`DeviceUser`** | OS / directory user | Appears in printing rankings; strictly separate from `DashboardUser`. |
| **`DashboardUser`** | Dashboard viewer | Implicit without login in the current single-tenant build. |
| **`TelemetryEvent`** | 5-min frozen snapshot (`v1.0`) | `activeSeconds + afkSeconds == intervalSeconds`; unfinished windows on sleep/pause/stop are discarded. |
| **`EmissionFactor`** | `(countryCode, month)` | `provisional` during an open month, `final` at close; static fallback seed when no external provider is configured or reachable. |
| **`TenantDailySummary`** | `(clientId, date)` | Daily energy/print rollups aggregated at tenant level only to avoid `device × day` cardinality. |

### Agent Invariants
- Raw hardware IDs (SMBIOS UUID, `/etc/machine-id`) are SHA-256 hashed locally and never transmitted in plain text.
- `SamplingWindow` exists **if and only if** `Collector.state == RUNNING`.
- When RAPL is unreadable or unprivileged, `hardware.cpu.powerWatts` is `null` (never `0.0`).
- `OutboxQueue` persists every frozen snapshot before upload and caps retention at `2,016` entries (oldest evicted first).
- Only `Collector` mutates window/lifecycle/sensor state; only `BackgroundSender` mutates sync retry state.

## 5. Architecture Decisions

- **Backend:** [ADR-01](adr/ADR-01-unified-ingestion-idempotency.md) (ingestion & idempotency), [ADR-02](adr/ADR-02-exact-structures-cardinality.md) (exact rankings & cardinality), [ADR-03](adr/ADR-03-on-read-emissions-calculation.md) (on-read emissions), [ADR-04](adr/ADR-04-ports-strategy-local-vs-production.md) (ports & Strategy/DIP).
- **Linux Agent:** [ADR-05](adr/ADR-05-csp-actor-lite-concurrency.md) (CSP concurrency), [ADR-06](adr/ADR-06-daemon-runtime-go.md) (Go runtime), [ADR-07](adr/ADR-07-linux-sensor-afk-cups-methods.md) (Accepted — Linux sensors & Arch benchmarks), [ADR-08](adr/ADR-08-local-outbox-bbolt-persistence.md) (`bbolt` outbox), [ADR-09](adr/ADR-09-tray-gui-stack-local-ipc.md) (Superseded by ADR-10), [ADR-10](adr/ADR-10-unified-binary-vanilla-wails-ui.md) (unified binary & vanilla Wails UI).
- **Scope:** [ADR-11](adr/ADR-11-android-mobile-agent-rejected.md) (Rejected — Android mobile telemetry agent).
