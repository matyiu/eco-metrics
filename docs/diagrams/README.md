# Diagrams

Exported SVG diagrams for the Linux workstation agent (`apps/eco-metrics-agent`). High-level C4 diagrams (Levels 1–3) live directly as Mermaid in [../architecture.md](../architecture.md).

| File | Description |
| :--- | :--- |
| [use-case-diagram-agent.svg](use-case-diagram-agent.svg) | Actors and use cases (`UC-01`–`UC-09`) for the local agent |
| [activity-1-sampling-loop.svg](activity-1-sampling-loop.svg) | 5-minute sampling, window freeze, and write-ahead outbox persistence (`UC-02`, `UC-03`) |
| [activity-2-sending-saved-data.svg](activity-2-sending-saved-data.svg) | FIFO drain, acknowledgement, and exponential backoff (`UC-04`) |
| [activity-3-lifecycle-events.svg](activity-3-lifecycle-events.svg) | Sleep, pause, resume, shutdown, and stop handling (`UC-05`, `UC-08`, `UC-09`) |
| [interface-navigation-map.svg](interface-navigation-map.svg) | System tray menu and Wails dialog navigation (`status`, `settings`, `setup`) |
| [class-diagram-agent.svg](class-diagram-agent.svg) | Full CSP (Actor-Lite) domain and concurrency class diagram |
