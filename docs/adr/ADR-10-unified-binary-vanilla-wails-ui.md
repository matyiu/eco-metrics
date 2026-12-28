# ADR-10: Unified Agent Binary and Vanilla Wails UI

**Supersedes:** [ADR-09](ADR-09-tray-gui-stack-local-ipc.md)

## Status
Accepted

## Context
During Phase 2 implementation (`apps/eco-metrics-agent/`), maintaining two separate binaries and a React/TypeScript/Tailwind build pipeline added unnecessary packaging and toolchain complexity for a small 3-view utility dialog (`status`, `settings`, `setup`).

## Decision
1. **Single binary (`cmd/ecometrics`):** Consolidate into one CLI with subcommands: `agent`, `tray`, `ui`, `install`, and `uninstall`.
2. **Vanilla HTML/CSS/JS UI:** Serve lightweight static assets from `cmd/ecometrics/frontend/` via Wails with zero Node/React/Tailwind build steps.
3. **Versioned IPC (`/v1/*`) + idle handoff:** Prefix IPC endpoints with `/v1/` and add `POST /v1/session/activity` so the unprivileged tray can report desktop idle/inhibit signals to the root daemon.
4. **Zero-dotfile desktop integration:** Ship `/etc/systemd/user/ecometrics-tray.service` (group-gated to `ecometrics`) with D-Bus single-instance guarding (`org.ecometrics.Tray`) and apply `_NET_WM_WINDOW_TYPE_DIALOG` via GTK3/CGO so tiling WMs (e.g., i3wm) and desktop environments open `ecometrics ui` as a floating, resizable dialog.

## Consequences
- **Positive:** One binary to install and package, zero frontend build step, reliable tray autostart across window managers, and native floating dialog behavior without touching personal dotfiles.
- **Trade-off:** Linking Wails/WebKitGTK into the unified binary raises idle `ecometrics tray` RSS to **`~52 MB`** (vs. the `~5–10 MB` target originally envisioned in [ADR-09](ADR-09-tray-gui-stack-local-ipc.md)). Splitting the tray back out from Wails/WebKitGTK is a known follow-up optimization if lower idle tray memory becomes a priority.
