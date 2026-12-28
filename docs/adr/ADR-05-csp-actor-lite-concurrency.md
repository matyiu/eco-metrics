# ADR-05: CSP (Actor-Lite) Concurrency Model for the Local Agent

## Status
Accepted

## Context
The Linux local agent must coordinate several asynchronous event sources at once while meeting strict footprint, reliability, and lifecycle constraints:

- **Low footprint and reviewability:** Minimal CPU/RAM usage and readable code without heavy concurrency frameworks.
- **Decoupled sampling vs. upload:** Write-ahead disk persistence and HTTP FIFO draining with exponential backoff must never block sampling ticks.
- **Fault-isolated sensors:** `CPU/RAPL`, `EDID/DPMS`, session/AFK, and `CUPS` probes can stall or fail independently.
- **OS lifecycle priority:** Urgent signals (`PrepareForSleep`, `SIGTERM`, `Pause`, `Stop`) must preempt normal ticks and discard partial windows cleanly.

Four concurrency models were evaluated:

| Criterion | Single-Threaded Event Loop | Mutex / Locks | Formal Actor Model | CSP / Actor-Lite |
| :--- | :--- | :--- | :--- | :--- |
| **Blocking sensors** | Weak if a probe or `fsync` stalls the loop. | Good if reads run outside locks with in-flight invalidation. | Strong (isolated child actors with timeouts). | Strong (parallel reads with explicit timeout/cancel). |
| **Urgent lifecycle signals** | Good without blocking I/O. | Fragile as state grows (manual flags). | Medium by default (FIFO mailbox mixes ticks and urgent signals). | Strong (dedicated lifecycle channel checked with priority). |
| **Sampling vs. upload split** | Good with non-blocking I/O. | Good with careful lock ordering. | Strong (independent actors). | Strong (independent loops + non-blocking notify channel). |
| **Footprint & readability** | Low footprint; trickier with worker pools. | Low footprint; requires manual discipline. | Extra framework/envelope/correlation overhead. | Strong (language primitives only, readable control flow). |

## Decision
Adopt **CSP (Actor-Lite)** for the local device agent:

- **Single owner per mutable state:** Each loop (`Collector`, `BackgroundSender`, `LifecycleWatcher`, `IPCServer`) exclusively owns and mutates its own state, eliminating lock ordering issues and data races.
- **Priority-separated typed channels:** Urgent signals (`SLEEP`, `WAKE`, `STOP`, `PAUSE`, `RESUME`) use a dedicated lifecycle channel checked before regular sampling ticks and GUI requests.
- **Timeout-bounded parallel probes:** Every tick runs OS sensors concurrently with explicit timeouts and cancellation, degrading any failing probe to `null` / `UNAVAILABLE` without stalling the window.
- **Process-level supervision:** Fatal crashes rely on `systemd` (`Restart=on-failure`) rather than an in-process actor supervision tree.

## Consequences
- **Positive:** Clear state ownership, explicit priority for sleep/shutdown signals, no actor framework dependencies, and straightforward unit testing.
- **Trade-off:** No automatic internal supervision tree or network transparency (unnecessary for a single local daemon with four fixed loops). Retry logic and shutdown ordering must be written explicitly.
