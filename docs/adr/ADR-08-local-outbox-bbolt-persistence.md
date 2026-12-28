# ADR-08: Local Outbox and Config Persistence (`bbolt` + Atomic JSON)

## Status
Accepted

## Context
`AgentDaemon` ([ADR-06](ADR-06-daemon-runtime-go.md)) needs local persistence for two different access patterns:

1. **Human-facing config & identity (`config.json` + `device_id`):** Inspectable from a terminal, updated atomically from the Settings UI so crashes never leave partial files, and stable across restarts (*read-or-create* identity).
2. **Write-ahead FIFO queue (`outbox.db` + CUPS job watermark):** Persist frozen `TelemetryEvent` v1.0 snapshots *before* upload, drain strictly oldest-first (`peekOldest` → `ackOldest`), expose instant `pendingCount` / `oldestPendingAt`, and enforce a **7-day / 2,016-event FIFO cap** (~1.5 MB max) evicting oldest entries on overflow.

Four pure-Go (`CGO_ENABLED=0`) candidates were evaluated:

| Criterion | **`bbolt`** *(B+tree KV)* | **SQLite WAL** *(`modernc.org/sqlite`)* | **Append-Only JSONL** | **File-per-Event Dir** |
| :--- | :--- | :--- | :--- | :--- |
| **Pure Go / size** | Pure Go, ~1–2 MB, zero `cgo`. | Pure Go transpile, adds ~10–15 MB. | Zero dependencies. | Zero dependencies. |
| **Crash safety** | ACID CoW B+tree + `fsync`; single `.db` file. | ACID WAL; 3 files. | Fragile front-compaction. | Atomic rename per file; `os.Remove` on ack. |
| **FIFO + 2,016 cap** | Atomic in one write txn (`NextSequence`, `Cursor().First()`, `Stats().KeyN`). | Atomic SQL `LIMIT 1` / `DELETE` / `COUNT(*)`. | Awkward front deletion. | Sorted filenames + `ReadDir`. |
| **Footprint** | ~1–2 MB file, negligible CPU at 1 write / 5 min. | Full SQL engine for one queue. | Low append, compaction spikes. | Up to 2,016 small files / inode churn. |
| **Debuggability** | Binary `.db` file (inspectable via CLI). | `sqlite3` CLI. | Plain text. | Plain text. |

## Decision
Split persistence by audience and access pattern:

1. **`OutboxQueue` & CUPS watermark → `go.etcd.io/bbolt`:**
   - Single ACID file (`/var/lib/ecometrics/outbox.db` in root mode; XDG state dir in non-root fallback).
   - `outbox` bucket: 8-byte big-endian `NextSequence()` keys → raw `TelemetryEvent` v1.0 JSON; `append()` evicts `Cursor().First()` when `KeyN > 2016` inside the same transaction.
   - `meta` bucket: stores `cups_last_job_id` so restarts never double-count completed print jobs.
2. **`AgentConfig` & `deviceId` → Plain-text files with atomic replace:**
   - Written via temp file → `fsync` → `os.Rename` at FHS/XDG paths (see [contracts.md](../contracts.md#21-standard-linux-paths)).

## Consequences
- **Positive:** Crash-safe ACID write-ahead queue in a single pure-Go dependency, exact FIFO eviction, instant status counts, and human-editable JSON config.
- **Trade-off:** Binary outbox file instead of plain text (mitigated by exposing queue depth and oldest timestamp over local IPC).
