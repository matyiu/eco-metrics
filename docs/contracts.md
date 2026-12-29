# Contracts

Single source of truth for ingestion payloads, storage schemas, REST and local IPC APIs, retry rules, Linux paths, and monorepo conventions in **Eco-Metrics**. Business rules and conversion baselines live in [product.md](product.md); architecture views live in [architecture.md](architecture.md); rationale lives in [adr/](adr/README.md).

---

## 1. Ingestion Contract (`TelemetryEvent` v1.0)

Endpoint: `POST /v1/telemetry/events` (`IngestionGateway`)

```json
{
  "schemaVersion": "1.0",
  "eventTime": "2026-12-22T14:55:00.000Z",
  "clientId": "demo-tenant-01",
  "device": {
    "id": "dev-0042",
    "name": "LT-MAD-0042",
    "user": "alice"
  },
  "locationSignals": {
    "publicIp": "185.22.14.9",
    "timezone": "Europe/Madrid",
    "locale": "es-ES"
  },
  "activity": {
    "intervalSeconds": 300,
    "activeSeconds": 240,
    "afkSeconds": 60
  },
  "hardware": {
    "cpu": {
      "model": "Intel Core i7-12700H",
      "powerWatts": {
        "min": 12.0,
        "avg": 28.5,
        "max": 54.0
      }
    },
    "displays": [
      {
        "model": "Dell P2422H",
        "inches": 23.8,
        "powerWatts": 15.0
      }
    ]
  },
  "printing": [
    {
      "printerName": "HP LaserJet Pro M404dn - Floor 2",
      "colorPages": 2,
      "bwPages": 10
    }
  ]
}
```

### Edge Validation Rules (`IngestionGateway`)
- **Required fields:** `eventTime` (ISO 8601 UTC, used for event-time deduplication per [ADR-01](adr/ADR-01-unified-ingestion-idempotency.md)), `clientId`, `device.id`, `device.name`, and `device.user`.
- **Invalid payload:** Do **not** return `400` (prevents retry loops on misbehaving clients). Drop the event without publishing to `EventStream`, log a warning, and increment `dropped_invalid_events`.
- **Edge duplicate (`IngestionCache`):** Do not publish to `EventStream`; return `202 Accepted`.
- **Rate limit exceeded:** Return `429 Too Many Requests` (after exhausting burst allowance).
- **Dedupe window:** Defaults to `300` seconds (5 min), configurable via `DEDUPE_WINDOW_SECONDS`.

### Field Mapping & Calculation Rules

| Field | Linux Agent Source | Rules & Edge Cases |
| :--- | :--- | :--- |
| `schemaVersion` | Constant | Always `"1.0"`. |
| `eventTime` | `SamplingWindow.freeze()` | ISO 8601 UTC window end timestamp. |
| `clientId` | `config.json` | Default `"demo-tenant-01"`. |
| `device.id` | `DeviceIdentityResolver` | *Read-or-create*: `deviceIdOverride` → persisted `device_id` → SHA-256 SMBIOS UUID (denylist-filtered) → SHA-256 `/etc/machine-id` → UUIDv4. |
| `device.name` | `os.Hostname()` | Probed once at startup. |
| `device.user` | `SessionSensor` (`logind`) | Active graphical seat user; falls back to `"unknown"`. |
| `locationSignals` | OS env / optional IP | `timezone` and `locale` are resolved in-flight with `publicIp` (priority: `timezone > locale > publicIp`) into ISO `countryCode`. Raw signals are **not** stored in Redis/MongoDB/API. |
| `activity` | `SamplingWindow` + `SessionSensor` | `intervalSeconds: 300`; `activeSeconds + afkSeconds == 300`. Sleep/suspend gaps are excluded; unfinished windows are discarded. |
| `hardware.cpu.model` | `/proc/cpuinfo` | Probed once at startup. |
| `hardware.cpu.powerWatts` | `CpuSensor` (RAPL / `amd_energy`) | `{ min, avg, max }` across valid ticks (`0 <= min <= avg <= max`); backend integrates energy from `avg` (`Wh = avg * intervalSeconds / 3600`). Emits `null` (never `0.0`) when unreadable; backend applies `DEFAULT_CPU_AVG_WATTS` (`20 W`). |
| `hardware.displays[]` | `DisplaySensor` (DRM EDID/DPMS) | Majority-state DPMS rule: `powerWatts: null` when `On` ≥ 50% of ticks (backend estimates via [product.md](product.md#conversion-baselines--fallbacks)), `0.0` otherwise (preserved via `??`). |
| `printing[]` | `PrintSensor` (CUPS IPP) | Terminal job deltas (`completed`, `canceled`, and `aborted` with `pages > 0`) not yet in `cups_acked_job_ids`; deduplicated per window and acknowledged atomically on `outbox.Append`; omits `job-name`. **TODO (production):** virtual/PDF printers are intentionally not filtered in local demo mode. |

---

## 2. Storage Schemas

Module prefix for Redis keys and MongoDB collections: **`eco`**.

### 2.1 Redis — `IngestionCache` (`redis-ingestion-cache`)

| Key | Type | Purpose | TTL |
| :--- | :--- | :--- | :--- |
| `rl:{deviceId}` | Hash / String | Burst-tolerant rate-limit token bucket. | `INGESTION_RATE_LIMIT_WINDOW_SECONDS` (default `60s` dev / `600s` prod) |
| `dedupe:{deviceId}:{win}` | String (`"1"`) | Edge retry filter using event time rounded to `DEDUPE_WINDOW_SECONDS`. | `INGESTION_DEDUPE_TTL_SECONDS` (default `7200s`) |

### 2.2 Redis — `HotStore` (`redis-hot-store`)

| Key | Type | Fields (`HINCRBY` / `HINCRBYFLOAT` / `HSET`) |
| :--- | :--- | :--- |
| `dedupe:{deviceId}:{win}` | String (`"1"`) | Consumer batch idempotency ([ADR-01](adr/ADR-01-unified-ingestion-idempotency.md)). TTL `TELEMETRY_DEDUPE_TTL_SECONDS` (default `7200s`). |
| `eco:devices:{clientId}:{YYYY-MM}:{deviceId}` | Hash | `activeSec`, `afkSec`, `cpuKwh:{CC}`, `displayKwh:{CC}`, `afkKwh:{CC}`, `deviceName`, `lastUser`, `displaysJson`. |
| `eco:daily:{clientId}:{YYYY-MM-DD}` | Hash | `cpuKwh:{CC}`, `displayKwh:{CC}`, `afkKwh:{CC}`, `colorPages`, `bwPages`. |
| `eco:printers:{clientId}:{YYYY-MM}:{printerNorm}` | Hash | `colorPages`, `bwPages`, `printerName`, `lastUser`. |
| `eco:user_prints:{clientId}:{YYYY-MM}:{deviceUser}` | Hash | `colorPages`, `bwPages`. |

**Flush (`DataConsolidator`):** Every `CONSOLIDATOR_INTERVAL_SECONDS` (default `900s`), scans `eco:*`, renames each key to `key:flushing:{jobId}`, applies `$inc` to MongoDB, and deletes the temporary key so concurrent writes are never lost.

### 2.3 MongoDB — `PrimaryDB` (`primary-db`)

| Collection | Granularity | Key Fields | Indexes |
| :--- | :--- | :--- | :--- |
| `eco_device_monthly_metrics` | 1 doc / `(clientId, month, deviceId)` | `deviceName`, `lastUser`, `activeSeconds`, `afkSeconds`, `displays[]`, `byCountry: { CC: { cpuKwh, displayKwh, afkKwh } }` | `(clientId, month, deviceId)` unique; `(clientId, month, activeSeconds: -1)`; `(clientId, month, afkSeconds: -1)` |
| `eco_tenant_daily_metrics` | 1 doc / `(clientId, date)` | `month`, `kwhByCountry: { CC: { cpuKwh, displayKwh, afkKwh } }`, `printing: { colorPages, bwPages, totalPages }` | `(clientId, date)` unique; `(clientId, month, date)` |
| `eco_printer_monthly_metrics` | 1 doc / `(clientId, month, printerNameNormalized)` | `printerName`, `lastUser`, `colorPages`, `bwPages`, `totalPages` | `(clientId, month, printerNameNormalized)` unique; `(clientId, month, totalPages: -1)` |
| `eco_user_print_monthly_metrics` | 1 doc / `(clientId, month, deviceUser)` | `colorPages`, `bwPages`, `totalPages` | `(clientId, month, deviceUser)` unique; `(clientId, month, totalPages: -1)` |
| `eco_emission_factors` | 1 doc / `(countryCode, month)` | `gCo2ePerKwh`, `mgRadioactivePerKwh`, `status` (`provisional`/`final`), `source` | `(countryCode, month)` unique |

### 2.4 Local Agent Storage (`bbolt` + Atomic JSON)

Per [ADR-08](adr/ADR-08-local-outbox-bbolt-persistence.md), `outbox.db` holds two buckets:

| Bucket | Key | Value | Bounds / Behavior |
| :--- | :--- | :--- | :--- |
| `outbox` | 8-byte big-endian `uint64` (`NextSequence()`) | Raw `TelemetryEvent` v1.0 JSON | `append()` evicts `Cursor().First()` if `KeyN > 2016` (7-day FIFO cap) in the same atomic transaction. |
| `meta` | `"cups_last_job_id"` | UTF-8 string (e.g., `"42"`) | Highest numeric CUPS job ID acknowledged (kept for inspection and legacy upgrade compatibility). |
| `meta` | `"cups_acked_job_ids"` | JSON string array (e.g., `["41","42"]`) | Set of acknowledged CUPS terminal job IDs retained by CUPS (`which-jobs=completed`), pruned as CUPS evicts old jobs. Handles out-of-order completion without dropping jobs. |
| `meta` | `"cups_baseline_seeded"` | `"1"` | Set once cold-start CUPS baseline seeding succeeds so empty queues are distinguished from never-seeded installs. |

---

## 3. REST API Contract (`eco-api`)

Base prefix: `/v1/eco`

- **Tenant header:** `X-Client-Id` (defaults to `demo-tenant-01`; no auth in current build).
- **Date params:** `month=YYYY-MM` (defaults to current month), `year=YYYY`. Durations are returned in **hours**.
- **Pagination:** `page=1&limit=20` (max `100` items), returning `{ items, pagination: { page, limit, total } }`.
- **Energy metric toggle (`co2` / `radioactive`):** Persisted in browser `localStorage`.

| View | Endpoint | Returns |
| :--- | :--- | :--- |
| **Overview** | `GET /v1/eco/overview?month=YYYY-MM&year=YYYY` | Combined monthly KPIs (`kgCo2e`, `mgRadioactive`, normalized trends), annual monthly series, and `contextualMessage`. |
| **Printing summary** | `GET /v1/eco/printing/summary?month=YYYY-MM&year=YYYY` | Monthly KPIs (`bwPages`, `colorPages`, `totalPages`, `kgCo2e`, normalized trends), annual series, and `contextualMessage`. |
| **Printing Top 100** | `GET /v1/eco/printing/rankings?month=YYYY-MM&by=printers\|users&page=1&limit=20` | Exact Top 100 printers or users ordered by `totalPages` desc. |
| **Energy summary + daily** | `GET /v1/eco/energy/summary?month=YYYY-MM` | Monthly KPIs (`totalKwh`, `cpuKwh`, `displayKwh`, `afkKwh`, `kgCo2e`, `mgRadioactive`, normalized trends), daily series with both metrics, and `contextualMessage`. |
| **Energy Top 100** | `GET /v1/eco/energy/rankings?month=YYYY-MM&sortBy=co2\|radioactive\|kwh\|activeHours\|afkHours&page=1&limit=20` | Exact Top 100 devices calculated on read from `PrimaryDB`. |
| **Device detail** | `GET /v1/eco/devices/:deviceId?month=YYYY-MM` | Metadata, `displays[]`, hours, component breakdown (`cpu`, `displays`, `afk`), and `byCountry` with applied factor and `status`. |

---

## 4. Linux Agent Paths, Config & Local IPC

### 4.1 Standard Linux Paths

| Artifact | Root (`systemd`) — FHS | Non-Root Fallback — XDG |
| :--- | :--- | :--- |
| **Config file** | `/etc/ecometrics/config.json` (`0770 root:ecometrics`) | `${XDG_CONFIG_HOME:-~/.config}/ecometrics/config.json` |
| **Persisted `device_id`** | `/var/lib/ecometrics/device_id` | `${XDG_STATE_HOME:-~/.local/state}/ecometrics/device_id` |
| **Outbox DB (`bbolt`)** | `/var/lib/ecometrics/outbox.db` | `${XDG_STATE_HOME:-~/.local/state}/ecometrics/outbox.db` |
| **IPC Unix socket** | `/run/ecometrics/agent.sock` (`0660 root:ecometrics`) | `${XDG_RUNTIME_DIR:-/tmp/ecometrics-$UID}/ecometrics/agent.sock` (`0600`) |

### 4.2 `config.json` & Environment Overrides

```json
{
  "gatewayUrl": "http://localhost:3001",
  "clientId": "demo-tenant-01",
  "afkThresholdSec": 300,
  "deviceIdOverride": null,
  "logLevel": "info"
}
```

- **Atomic writes:** `<path>.tmp` → `fsync` → `os.Rename`.
- **Validation:** valid `http://` or `https://` `gatewayUrl`, non-empty `clientId`, `afkThresholdSec > 0`, `logLevel` in `{"info", "debug"}`.
- **Env overrides:** `ECOM_GATEWAY_URL`, `ECOM_CLIENT_ID`, `ECOM_AFK_THRESHOLD_SEC`, `ECOM_DEVICE_ID`, `ECOM_LOG_LEVEL`.

### 4.3 Local IPC API (`/v1/*` over HTTP/UDS)

| Endpoint | Request | Success Response | Error / Behavior |
| :--- | :--- | :--- | :--- |
| `GET /v1/status` | *(none)* | `200 OK` `{ state, privilegeMode, sensorHealth, pendingCount, oldestPendingAt, lastSyncTime }` | Read-only. Missing `config.json` surfaces `SETUP_REQUIRED` in tray. |
| `PATCH /v1/config` | Partial/full `ConfigPatch` | `200 OK` `{ applied: true, config }` | `422` `{ errors: { field: reason } }`; active config unchanged. |
| `POST /v1/sync` | *(none)* | `202 Accepted` `{ triggered: true }` | Non-blocking send on `syncNotifyCh` (bypasses backoff timer). |
| `POST /v1/pause` | `{ "paused": true \| false }` | `200 OK` `{ state }` | `paused: true` discards unfinished window, preserves outbox. |
| `POST /v1/stop` | *(none)* | `202 Accepted` `{ stopping: true }` | Sends `STOP` on `lifecycleCh`: discards partial window, closes `outbox.db`. |
| `POST /v1/session/activity` | `{ idleSeconds, inhibited, source }` | `200 OK` `{ accepted: true }` | Allows unprivileged tray `UserIdleProbe` to pass desktop idle/inhibit state to daemon. |

---

## 5. Agent Retry & Backoff Rules

`BackgroundSender` drains `outbox.db` strictly oldest-first (`POST <gatewayUrl>/v1/telemetry/events`, 10 s timeout):

| HTTP Result | `SendOutcome` | Action |
| :--- | :--- | :--- |
| `200 OK` / `202 Accepted` | `ACCEPTED` / `DUPLICATE_ACCEPTED` | Call `ackOldest()`, reset `consecutiveFailures = 0`, update `lastSyncTime`, continue draining. |
| `429`, `5xx`, or network/timeout | `RETRYABLE_ERROR` | Leave event at head. Increment failures and sleep with **exponential backoff + jitter** (`10s → 20s → ...` capped at `15m`; honor `Retry-After` if larger). Woken early by `POST /v1/sync`. |
| Other `4xx` | `REJECTED` | Log structured error and drop the poisoned head (`ackOldest()`) so it cannot block the FIFO queue. |

---

## 6. Monorepo Layout & Testing Strategy

```text
eco-metrics/
├── docker-compose.yml              # primary-db, redis-ingestion-cache, redis-hot-store
├── .env.example                    # Strategy drivers & local defaults
├── packages/
│   ├── domain/                     # Entities, Zod schemas, ports, formulas & fallback tables
│   └── event-stream/               # Redis Streams EventStreamPort adapter
└── apps/
    ├── device-simulator/           # Multi-country mock telemetry emitter
    ├── ingestion-gateway/          # Fastify edge (validation, rate limit, dedupe)
    ├── telemetry-processor/        # Stream batch consumer (idempotency, anti-VPN)
    ├── eco-jobs/                   # FactorHydrator & DataConsolidator
    ├── eco-api/                    # NestJS REST API (DDD layout)
    ├── dashboard-web/              # Next.js + Tailwind + Apache ECharts
    └── eco-metrics-agent/          # Go module (excluded from pnpm workspace)
        ├── cmd/ecometrics/         # Unified CLI (agent, tray, ui, install, uninstall) + frontend/
        ├── cmd/bench-agent/        # Shortened-cycle benchmark driver
        ├── internal/               # domain / app / adapters (linux, outbox, gateway, ipc, tray)
        └── packaging/              # systemd units & desktop autostart
```

### Key Environment Drivers
- `EVENT_STREAM_DRIVER=redis-streams`
- `CARBON_PROVIDER=static` *(optional: `electricity-maps` + `ELECTRICITY_MAPS_API_KEY`)*
- `GEOIP_PROVIDER=mock` *(optional: `maxmind` + `GEOIP_DB_PATH` pointing to a local DB-IP Country Lite or MaxMind GeoLite2 Country `.mmdb` file)*
- `DEDUPE_WINDOW_SECONDS=300`
- `CONSOLIDATOR_INTERVAL_SECONDS=900`

### Testing Strategy
- **TypeScript (`vitest`):** Sociable unit tests exercise full application services + real domain logic with in-memory ports (no Docker). Minimal `.infra.spec.ts` tests verify real Redis/MongoDB adapters.
- **Go (`go test -race ./...`):** Sociable CSP loop tests using in-memory doubles plus real disk/socket adapter tests for `bbolt` outbox, atomic `config.json`, and HTTP/UDS IPC.
- **Acceptance evidence:** See [phase2-acceptance.md](phase2-acceptance.md) for the recorded Phase 2 verification matrix and hardware benchmarks.
