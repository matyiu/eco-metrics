# Eco-Metrics — Carbon Tracking Module

Local monorepo for **Eco-Metrics (`eco-metrics`)**, built with Node.js (Active LTS 24), TypeScript (`strict: true`), `pnpm` workspaces, and a lightweight Go Linux device agent (`apps/eco-metrics-agent`).

## Monorepo Structure

```text
eco-metrics/
├── docker-compose.yml          # Local Redis & MongoDB infrastructure
├── .env.example                # Strategy drivers & local connection strings
├── docs/
│   ├── phase2-acceptance.md    # Phase 2 E2E acceptance report
│   └── demo/                   # Dashboard screenshots, deck & demo video
├── packages/
│   ├── domain/                 # Shared entities, Zod schemas, ports & emission formulas
│   └── event-stream/           # Redis Streams event bus adapter
└── apps/
    ├── device-simulator/       # Phase 1 mock telemetry emitter (multi-country, VPN, dupes)
    ├── ingestion-gateway/      # HTTP ingestion edge (validation, rate limit, dedupe)
    ├── telemetry-processor/    # Stream consumer accumulating hot metrics
    ├── eco-jobs/               # DataConsolidator & FactorHydrator jobs
    ├── eco-api/                # NestJS REST API (Overview, Printing, Energy)
    ├── dashboard-web/          # Next.js + ECharts dashboard UI
    └── eco-metrics-agent/      # Phase 2 real Linux device agent (Go + SNI tray + Wails UI)
```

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

## Phase 2 — Local Linux Agent (`apps/eco-metrics-agent`)

Unified Go binary (`ecometrics`) with subcommands for `agent` (daemon), `tray` (SNI system tray), `ui` (on-demand Wails dialog), `install`, and `uninstall`:

```bash
cd apps/eco-metrics-agent
make build
go test -race ./...
sudo ./bin/ecometrics-0.1.0 install --user "$USER"
```

See [apps/eco-metrics-agent/packaging/README.md](apps/eco-metrics-agent/packaging/README.md) for FHS/XDG paths, `systemd` services (`ecometrics-agent.service` and `ecometrics-tray.service`), and benchmarks.
