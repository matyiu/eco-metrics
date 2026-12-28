# ADR-06: Daemon Runtime and Language (Go)

## Status
Accepted

## Context
The local Linux background daemon (`AgentDaemon`) needs to meet two tightly coupled requirements:

- **Low footprint & easy distribution:** Average CPU ≤ 1% (peak < 5%), low stable RAM, single-binary distribution across Ubuntu/Debian, Fedora, and Arch Linux, and fast human code review.
- **Native fit for [ADR-05](ADR-05-csp-actor-lite-concurrency.md) (CSP):** Clean single-owner loops, priority-separated typed channels, and timeout-bounded sensor reads without external concurrency frameworks.

Four candidates were evaluated:

| Criterion | **Go** | **Rust** | **C / C++** | **Node.js / TypeScript** *(baseline)* |
| :--- | :--- | :--- | :--- | :--- |
| **CSP / Actor-Lite fit** | **Native:** goroutines, typed `chan`, `select`, `context.WithTimeout`. | **Good with friction:** `tokio` works, but lifetimes/`Send`/`Sync`/`Pin` add complexity. | **Poor:** manual threads/locks or third-party libraries. | **Manual:** single-threaded loop; needs workers for blocking probes. |
| **Footprint & packaging** | **Very good:** ~8–15 MB RAM, < 0.5% avg CPU, static binary (`CGO_ENABLED=0`). | **Best:** ~3–8 MB RAM, no GC, static binary. | **Best footprint, hardest packaging:** ~2–5 MB RAM, fragile shared-lib linking across distros. | **Weak for 24/7 daemon:** ~45–70 MB idle RAM plus runtime or ~60–90 MB bundle. |
| **Human reviewability** | **High:** small language spec, explicit `if err != nil`, no macros. | **Low–medium initially:** steep borrow-checker/lifetime/macro overhead. | **Low:** manual memory and pointer safety review. | **Highest:** zero ramp-up for TypeScript teams. |
| **Linux OS probes** | **Strong (pure Go):** direct `sysfs`/DMI/EDID I/O, `godbus`, stdlib HTTP over Unix sockets. | **Strong:** `zbus` + `tokio`, heavier compile times and dep tree. | **Native:** direct `libdbus`/`libcups`, tied to distro versions. | **Fragile:** native bindings often pull `node-gyp` addons. |

## Decision
Use **Go** (with `CGO_ENABLED=0` static builds for the daemon internals) for `AgentDaemon`.

- `Collector`, `BackgroundSender`, `LifecycleWatcher`, and `IPCServer` map 1:1 to goroutines communicating over typed channels with `select` and `context.WithTimeout`.
- This decision covers `AgentDaemon` only; the desktop tray/GUI stack is evaluated separately in [ADR-09](ADR-09-tray-gui-stack-local-ipc.md) and [ADR-10](ADR-10-unified-binary-vanilla-wails-ui.md).

## Consequences
- **Positive:** Very low CPU/RAM footprint, easy cross-distro binary deployment, native CSP primitives, and auditable code.
- **Trade-off:** Slightly higher idle RAM than Rust or C (~10 MB vs. ~4 MB) and a lightweight GC (negligible at multi-second sampling intervals).
