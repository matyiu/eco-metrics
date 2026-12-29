# Architecture Decision Records

| ADR | Title | Status | Scope |
| :--- | :--- | :--- | :--- |
| [ADR-01](ADR-01-unified-ingestion-idempotency.md) | Unified ingestion, edge protection, and batch idempotency | Accepted | Backend |
| [ADR-02](ADR-02-exact-structures-cardinality.md) | Exact Top 100 structures, cardinality control, and periodic flush | Accepted | Backend |
| [ADR-03](ADR-03-on-read-emissions-calculation.md) | On-read emissions calculation and daily factor hydration | Accepted | Backend |
| [ADR-04](ADR-04-ports-strategy-local-vs-production.md) | Ports, Strategy Pattern, and dependency inversion | Accepted | Backend |
| [ADR-05](ADR-05-csp-actor-lite-concurrency.md) | CSP (Actor-Lite) concurrency model for the local agent | Accepted | Linux Agent |
| [ADR-06](ADR-06-daemon-runtime-go.md) | Daemon runtime and language (Go) | Accepted | Linux Agent |
| [ADR-07](ADR-07-linux-sensor-afk-cups-methods.md) | Linux sensor, AFK, and CUPS reading methods | Accepted | Linux Agent |
| [ADR-08](ADR-08-local-outbox-bbolt-persistence.md) | Local outbox and config persistence (`bbolt` + atomic JSON) | Accepted | Linux Agent |
| [ADR-09](ADR-09-tray-gui-stack-local-ipc.md) | Lightweight tray/GUI stack and local IPC (HTTP/UDS + Go/Wails) | Superseded by [ADR-10](ADR-10-unified-binary-vanilla-wails-ui.md) | Linux Agent |
| [ADR-10](ADR-10-unified-binary-vanilla-wails-ui.md) | Unified agent binary and vanilla Wails UI | Accepted | Linux Agent |
| [ADR-11](ADR-11-android-mobile-agent-rejected.md) | Android mobile telemetry agent | Rejected | Scope / Mobile |
| [ADR-12](ADR-12-offline-geoip-mmdb.md) | Offline MMDB geolocation for `GeoIpPort` | Accepted | Backend / Privacy |
| [ADR-13](ADR-13-carbon-emission-factor-source.md) | Carbon emission factor source (OWID/Ember CSV) | Accepted | Backend / Data |
