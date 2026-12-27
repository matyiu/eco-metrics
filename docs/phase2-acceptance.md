# Phase 2 E2E Acceptance Report (`eco-metrics-agent`)

**Date:** 2026-12-27  
**Environment:** Arch Linux `7.3.10-arch1-1`, `11th Gen Intel(R) Core(TM) i5-11320H @ 3.20GHz`, Go `1.27.5`  
**Contract Reference:** `Contratos - Fase 2` §6 (8-point acceptance checklist)

| # | Criterion | Status | Evidence |
| :--- | :--- | :--- | :--- |
| 1 | **Schema Parity (`ASR-1`)** | **PASS (unit + contract)** | `TelemetryEvent` v1.0 schema unchanged; `bench-agent` emitted valid v1.0 snapshots accepted by mock gateway (`eventsAccepted: 1`). Zero backend schema changes required. |
| 2 | **Privilege & Graceful Degradation (`ASR-2`, `ASR-5`)** | **PASS** | Root service `ecometrics-agent.service` is `active` with `/run/ecometrics/agent.sock` `660 root:ecometrics` and `/etc/ecometrics` `770 root:ecometrics`. Non-root (`euid=1000`, `UNPRIVILEGED_FALLBACK`) resolved `configPath` under `$XDG_CONFIG_HOME/ecometrics/config.json`, fell back to `source=machine_id_sha256`, emitted `cpu_watts=nil` (`null`, never `0.0`), and created zero dotfiles in `$HOME`. |
| 3 | **Display DPMS & Print-to-PDF** | **PASS (automated)** | `packages/domain/src/telemetry-calculations.spec.ts` explicitly verifies `display.powerWatts: 0.0` is preserved (not overwritten by `estimateDisplayWatts`). `TestPrintSensor_WatermarkAndColorFallback` + `TestEncodeIPPGetJobsRequest_OmitsJobName` verify mock IPP watermark filtering (no double-count), color fallback to `bwPages`, and omission of `job-name`. |
| 4 | **Offline Resilience & FIFO Cap (`ASR-4`)** | **PASS (automated)** | `bbolt` outbox queue crash/reopen persistence, FIFO cap (`2,016` oldest-first eviction), and `meta` watermark verified in `internal/adapters/outbox` and `internal/app/background_sender_test.go`. |
| 5 | **Lifecycle & Sleep Integrity (`ASR-6`)** | **PASS (automated)** | `TestLifecycleWatcher_ForwardsSleepWakeAndStop` verifies D-Bus `PrepareForSleep(true)` / `PrepareForSleep(false)` / `SIGTERM` transitions without suspending the live host. Non-root `bench-agent` shutdown logged `collector stopping; partial window discarded`. |
| 6 | **Footprint Ceiling (`ASR-3`)** | **PASS (daemon) / Known Limitation (tray)** | From `Benchmark sensor suite and full Eco-Metrics agent`: `AgentDaemon` (`tick=2s`, `window=60s`, `90s` soak, `pidstat`) measured **0.079% avg CPU** (<= 1%), **1.00% peak CPU** (< 5%), **8.51 MB -> 13.09 MB RSS (11.76 MB avg)**. Known limitation: idle `ecometrics tray` RSS averaged **52.26 MB** (vs. `~5-10 MB` target) because the unified binary links Wails/WebKitGTK. Tracked outside Phase 2 as a `@someday` follow-up task. |
| 7 | **Tray & Settings GUI Control (`UC-06`-`UC-09`) + Setup Installer** | **PASS (build + unit)** | `cmd/ecometrics/install.go` embeds canonical `packaging/ecometrics-agent.service` and `packaging/ecometrics-tray.desktop` via `packaging/embed.go` with `SUDO_USER` / `PKEXEC_UID` / `--user` support (`install_test.go`). Wails first-run setup UI (`mode: "setup"`) prompts between `root` (`pkexec`) installation and rootless XDG mode with explicit limitations and required acknowledgment checkbox. `make build` succeeded cleanly. |
| 8 | **Automated Test Suite** | **PASS** | `vitest run --exclude '**/*.infra.spec.ts'`: **25/25 files, 105/105 tests passed**. `go test -race ./...`: **8/8 packages passed** (zero race failures). `systemd-analyze verify packaging/ecometrics-agent.service`: valid unit. |

## Verification Notes
- Full live Docker-backed `.infra.spec.ts` integration tests require running local Redis/MongoDB containers (`pnpm infra:up`). Automated live backend E2E coverage is tracked separately in the `@someday` TaskNotes task `Add automated E2E integration test for real sample collection`.
- Idle `ecometrics tray` RSS optimization (splitting the tray binary from Wails/WebKitGTK) is tracked outside Phase 2 in the `@someday` task `Split tray binary from Wails-WebKitGTK to meet 5-10 MB RSS target`.
