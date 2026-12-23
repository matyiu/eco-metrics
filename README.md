# Eco-Metrics — Eco Metrics Module (Phase 1)

Local monorepo for the **Eco Metrics (`eco-metrics`)** demo module, built with Node.js (Active LTS 24), TypeScript (`strict: true`), and `pnpm` workspaces.

## Monorepo Structure

```text
eco-metrics/
├── docker-compose.yml          # Local infra (empty until services are needed)
├── .env.example                # Strategy drivers & local connection strings
├── packages/
│   └── domain/                 # Entities, Zod schemas, ports (ADR-04), formulas & fallback
└── apps/
    └── device-simulator/       # Multi-country, VPN, duplicate & invalid event simulator
```

## Quick Start

1. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
2. Start local infrastructure:
   ```bash
   pnpm infra:up
   ```
3. Install dependencies:
   ```bash
   pnpm install
   ```
4. Check status / run checks:
   ```bash
   pnpm infra:status
   pnpm typecheck
   pnpm test
   ```
