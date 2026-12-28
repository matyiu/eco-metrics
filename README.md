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

1. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
2. Start local infrastructure (Redis & MongoDB):
   ```bash
   pnpm infra:up
   ```
3. Install dependencies and run workspace checks:
   ```bash
   pnpm install
   pnpm typecheck
   pnpm test
   ```

### Linux Device Agent (`apps/eco-metrics-agent`)

Single Go binary (`ecometrics`) with `agent`, `tray`, `ui`, `install`, and `uninstall` subcommands:

```bash
cd apps/eco-metrics-agent
make build
go test -race ./...
sudo ./bin/ecometrics-0.1.0 install --user "$USER"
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
