# ADR-09: Lightweight Tray/GUI Stack and Local IPC (HTTP/UDS + Go/Wails)

## Status
Superseded by [ADR-10](ADR-10-unified-binary-vanilla-wails-ui.md)

## Context
`AgentDaemon` runs as a background service (`root` `systemd` by default, with non-root fallback), while `AgentTrayGUI` runs inside the unprivileged desktop user session. Two choices were evaluated:

1. **Local IPC protocol:** Expose `getAgentStatus`, `updateAgentConfig`, `triggerManualSync`, `setSamplingPaused`, and `stopAgent` without opening a TCP port.
2. **Tray & Settings GUI stack:** Provide a lightweight Linux system tray icon and modern settings window without Electron/Chromium RAM bloat.

### Local IPC Candidates

| Criterion | **HTTP/JSON over Unix Socket** *(stdlib `net/http`)* | **JSON-RPC 2.0 over UDS** | **gRPC over UDS** |
| :--- | :--- | :--- | :--- |
| **Dependencies** | Zero (Go stdlib). | Zero, manual framing/routing. | Heavy (`grpc-go`, Protobuf, codegen). |
| **Operation mapping** | Direct 1:1 REST endpoints. | Extra framing boilerplate. | Overkill for 5 local actions. |
| **Debuggability** | `curl --unix-socket`. | `socat` / custom scripts. | `grpcurl` + `.proto` files. |

### Tray & Settings GUI Candidates

| Criterion | **Go + Wails (WebKitGTK + React/TS/Tailwind)** | **Tauri (Rust + WebKitGTK)** | **Pure Go (`Fyne` / `Gio`)** | **Electron** *(baseline)* |
| :--- | :--- | :--- | :--- | :--- |
| **UI polish** | High (reuses React/TS/Tailwind). | High. | Utilitarian. | High. |
| **RAM** | ~5–10 MB idle (on-demand window); ~60–80 MB open. | ~5–10 MB idle; ~50–70 MB open. | ~25–45 MB open; OpenGL/CGO. | 120–200+ MB (rejected). |
| **Repo stack consistency** | Keeps repo Go + TypeScript. | Adds Rust solely for a thin UI shell. | Go only; OpenGL packaging friction. | TS only; fails footprint. |

## Decision (Original)
1. **Local IPC:** HTTP/JSON over Unix Domain Socket (`/run/ecometrics/agent.sock` `0660 root:ecometrics`, or `$XDG_RUNTIME_DIR/ecometrics/agent.sock` `0600`).
2. **Tray & GUI:** Pure-Go StatusNotifierItem (SNI) tray process paired with a separate on-demand Go + Wails (React/TS/Tailwind) settings window.

## Why It Was Superseded
During implementation, maintaining two separate binaries and a React/TS/Tailwind build pipeline added packaging and toolchain overhead for a 3-view utility window (`status`, `settings`, `setup`). [ADR-10](ADR-10-unified-binary-vanilla-wails-ui.md) kept HTTP/UDS and Go + Wails while consolidating into one binary with vanilla HTML/CSS/JS.
