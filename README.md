# Eco-Metrics

B2B environmental monitoring monorepo that turns workstation power, display activity, and print volume into **carbon footprint ($\text{kgCO}_2\text{e}$)** and **radioactive waste** trends. Built with Node.js (Active LTS 24), TypeScript (`strict: true`), `pnpm` workspaces, Redis, MongoDB, NestJS, Next.js + Apache ECharts, and a lightweight Go Linux agent (`apps/eco-metrics-agent`).

## Architecture Overview (C4 Level 2)

```mermaid
flowchart TB
    DashboardUser(["DashboardUser"])
    DeviceUser(["DeviceUser"])

    subgraph DeviceAgent["DeviceAgent (Linux workstation)"]
        AgentTrayGUI["AgentTrayGUI<br/>SNI tray + Wails dialog"]
        AgentDaemon["AgentDaemon<br/>Go (root / XDG)"]
        LocalOutbox[("LocalOutbox<br/>bbolt + JSON")]
    end

    subgraph Backend["EcoMetricsBackend"]
        IngestionGateway["IngestionGateway<br/>Fastify"]
        IngestionCache[("IngestionCache<br/>Redis")]
        EventStream[("EventStream<br/>Redis Streams")]
        TelemetryProcessor["TelemetryProcessor"]
        HotStore[("HotStore<br/>Redis Hashes")]
        Jobs["eco-jobs<br/>Consolidator + Hydrator"]
        PrimaryDB[("PrimaryDB<br/>MongoDB")]
        EcoAPI["eco-api<br/>NestJS"]
        DashboardWeb["dashboard-web<br/>Next.js + ECharts"]
    end

    DeviceUser --> AgentTrayGUI
    AgentTrayGUI -->|"HTTP / Unix sock"| AgentDaemon
    AgentDaemon --> LocalOutbox
    AgentDaemon -->|"POST /v1/telemetry/events"| IngestionGateway
    IngestionGateway --> IngestionCache
    IngestionGateway --> EventStream
    EventStream --> TelemetryProcessor
    TelemetryProcessor --> HotStore
    HotStore --> Jobs
    Jobs --> PrimaryDB
    DashboardUser --> DashboardWeb
    DashboardWeb -->|"REST /v1/eco/*"| EcoAPI
    EcoAPI --> PrimaryDB
```

See [docs/architecture.md](docs/architecture.md) for C4 Levels 1–3, domain invariants, and exported agent diagrams.

## Quick Start

1. Install dependencies, copy environment variables, and build workspaces:
   ```bash
   pnpm install
   cp .env.example .env
   pnpm build
   ```
2. Start infrastructure (Redis & MongoDB), seed emission factors, and run all backend/dashboard services:
   ```bash
   pnpm infra:up && pnpm db:seed
   pnpm services:dev
   ```
   Open the dashboard at `http://localhost:3000` (API at `http://localhost:3002`, Ingestion Gateway at `http://localhost:3001`).
3. In a second terminal, start the device simulator to stream mock telemetry:
   ```bash
   pnpm simulator
   ```

> **Note:** Both `pnpm services:start` and `pnpm services:dev` start Redis and MongoDB automatically via `pnpm infra:up`.

## Root Commands

| Command | What it does |
| :--- | :--- |
| `pnpm infra:up` / `pnpm infra:down` | Start (waiting for healthchecks) or stop Redis and MongoDB |
| `pnpm db:seed` | Hydrate emission factors into MongoDB and Redis once |
| `pnpm db:reset` | Wipe Docker volumes, restart infra, and re-seed emission factors |
| `pnpm services:start` | Start infra + all 5 services (`ingestion-gateway`, `telemetry-processor`, `eco-jobs`, `eco-api`, `dashboard-web`) using `.env` intervals |
| `pnpm services:dev` | Same as `services:start`, but overrides intervals for fast local feedback (`DEDUPE_WINDOW_SECONDS=30`, `CONSOLIDATOR_INTERVAL_SECONDS=15`) |
| `pnpm simulator` | Run `apps/device-simulator` to emit mock telemetry |
| `pnpm agent:build` | Build the Go Linux agent binary (`apps/eco-metrics-agent/bin/`) |
| `pnpm agent:install` | Build and install the system `systemd` agent (prompts for `sudo`) |
| `pnpm agent:install:user` | Build and open the setup UI to test unprivileged user-mode (XDG) install |
| `pnpm agent:uninstall` | Uninstall the system agent (prompts for `sudo`) |
| `pnpm agent:reset` | Wipe **both** user (XDG) and system (FHS, via `sudo`) agent config/state/sockets |
| `pnpm build` / `pnpm typecheck` / `pnpm test` | Build, typecheck, or run tests across the workspace |

For service-specific commands (e.g., running a single app, one-off consolidation, or `next dev`), run scripts directly inside `apps/<service>` via `pnpm --filter @eco-metrics/<service> <script>`.

## Fast Development Intervals

By default, `.env.example` uses longer production-like intervals (`DEDUPE_WINDOW_SECONDS=300`, `CONSOLIDATOR_INTERVAL_SECONDS=900`). To see updates quickly during local development without editing `.env`, use `pnpm services:dev` or override these variables:

| Variable | Default (`.env.example`) | `services:dev` override | Purpose |
| :--- | :--- | :--- | :--- |
| `DEDUPE_WINDOW_SECONDS` | `300` (5 min) | `30` (30 s) | Shared event-time deduplication window |
| `CONSOLIDATOR_INTERVAL_SECONDS` | `900` (15 min) | `15` (15 s) | How often `eco-jobs` consolidates Redis `HotStore` into MongoDB |
| `SIMULATOR_INTERVAL_SECONDS` | `5` (5 s) | — | How often `device-simulator` sends telemetry batches |

## Linux Device Agent (`apps/eco-metrics-agent`)

Single Go binary (`ecometrics`) with `agent`, `tray`, `ui`, `install`, and `uninstall` subcommands. From the repository root:

```bash
pnpm agent:install          # system systemd service (prompts for sudo)
pnpm agent:install:user     # rootless XDG mode via setup UI
pnpm agent:uninstall        # remove system service/files (prompts for sudo)
pnpm agent:reset            # wipe both user (XDG) and root (FHS) data
```

To run Go tests directly:
```bash
cd apps/eco-metrics-agent && go test -race ./...
```

See [apps/eco-metrics-agent/packaging/README.md](apps/eco-metrics-agent/packaging/README.md) for FHS/XDG paths, `systemd` units, and benchmark commands.

## Documentation

| Document | What it covers |
| :--- | :--- |
| [docs/product.md](docs/product.md) | Vision, non-punitive design, location privacy, conversion baselines, and non-goals |
| [docs/architecture.md](docs/architecture.md) | C4 Levels 1–3, domain model, invariants, and links to agent diagrams |
| [docs/contracts.md](docs/contracts.md) | `TelemetryEvent` v1.0, storage schemas, REST API, local IPC `/v1/*`, retry/backoff, and testing |
| [docs/adr/README.md](docs/adr/README.md) | Architecture Decision Records (`ADR-01`–`ADR-11`, including rejected mobile agent) |
| [docs/diagrams/README.md](docs/diagrams/README.md) | Native Excalidraw & Canvas SVG exports for the Linux agent |
| [docs/phase2-acceptance.md](docs/phase2-acceptance.md) | Phase 2 E2E acceptance checklist and Arch Linux benchmark results |
| [docs/timeline.md](docs/timeline.md) | First-person project story, workflow, and lessons learned |
| [docs/demo/](docs/demo/) | Dashboard screenshots, slide deck, and demo video |
