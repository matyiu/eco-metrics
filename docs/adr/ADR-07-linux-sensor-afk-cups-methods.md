# ADR-07: Linux Sensor, AFK, and CUPS Reading Methods

## Status
Accepted (verified via Arch Linux hardware spike)

## Context
Implemented in Go per [ADR-06](ADR-06-daemon-runtime-go.md) under the CSP model in [ADR-05](ADR-05-csp-actor-lite-concurrency.md), `AgentDaemon` reads hardware, display, session/AFK, sleep, and printing telemetry through isolated `SensorSuite` and `LifecycleWatcher` boundaries. Chosen probes had to satisfy:

- **Low footprint:** Average CPU ≤ 1% (peak < 5%) and low, stable RAM without `cgo` bindings or subprocess spawning.
- **Cross-distro portability & fault isolation:** Rely on standard interfaces on Ubuntu/Debian, Fedora, and Arch Linux, degrading to `null` / `UNAVAILABLE` when unprivileged or when a subsystem is absent.
- **OS lifecycle integrity:** Reliable `PrepareForSleep` and `SIGTERM`/`SIGINT` delivery so suspend time never inflates `afkSeconds`.
- **Privacy by design:** Never read or log window titles, running apps, keystrokes, screenshots, or print `job-name`.

## Candidates Evaluated

| Probe | Candidate A (Pure Go / Stdlib) | Candidate B (Go Dependency) | Rejected Baseline |
| :--- | :--- | :--- | :--- |
| **Startup identity & CPU info** | Direct reads: `/sys/class/dmi/id/product_uuid` (SHA-256), `/etc/machine-id` (SHA-256), `/proc/cpuinfo` | `gopsutil/host` & `gopsutil/cpu` | Spawning `dmidecode` / `lscpu` |
| **`CpuSensor` (RAPL)** | Direct reads of `/sys/class/powercap/intel-rapl:*/energy_uj` + `max_energy_range_uj` (package domains only), plus `intel-rapl-mmio:*` and AMD `amd_energy` `hwmon` fallback | `prometheus/procfs` / `gopsutil` | Generic `hwmon` / `lm-sensors` |
| **`DisplaySensor` (EDID/DPMS)** | Direct reads of `/sys/class/drm/card*-*/{status,dpms,edid}` + minimal ~60-line Go EDID parser | External EDID parser library | `xrandr` / `wlr-randr` (fails from root daemon, X11/Wayland split) |
| **`SessionSensor` & `LifecycleWatcher`** | `godbus/dbus/v5` querying `systemd-logind` (`PrepareForSleep`, `LockedHint`, `IdleHint`, active seat) | Desktop idle protocols (`Mutter`, `ScreenSaver`, `xprintidle`) via tray IPC | Polling `who`/`utmp` |
| **`PrintSensor` (CUPS)** | Minimal IPP request over `/run/cups/cups.sock` using stdlib `net/http` | `OpenPrinting/goipp` | Tailing `/var/log/cups/page_log` (disabled/format-dependent) |

## Hardware Spike Results

Measured on Arch Linux (`7.3.10-arch1-1`, `Intel i5-11320H`) using `go test -bench -benchmem` (`ECOM_BENCH_LIVE=1`, `root`) and `pidstat -u -r -h` for the full daemon soak (`tick=2s`, `window=60s`, `duration=90s`, 89 samples):

| Probe | Winner | Avg / Peak CPU (full daemon) | RSS RAM (full daemon) | Latency / Allocs per Call (live) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Startup (DMI / CPU / machine-id)** | Pure Go stdlib | `0.079%` / `1.00%` | `8.51–13.09 MB` | SMBIOS `9.3 µs` / `6 allocs`; cpuinfo `98.9 µs` / `21 allocs`; machine-id `4.2 µs` / `6 allocs` | Raw serial never leaves host (`smbios_sha256`). |
| **`CpuSensor` (RAPL)** | Pure Go stdlib | `0.079%` / `1.00%` | `8.51–13.09 MB` | `60.5 µs` / `33,384 B` / `71 allocs` | Measured `9.81 / 12.61 / 16.56 W` min/avg/max over 60 s window. |
| **`DisplaySensor` (EDID/DPMS)** | Pure Go stdlib + ~60-line EDID parser | `0.079%` / `1.00%` | `8.51–13.09 MB` | `63.9 µs` / `35,270 B` / `86 allocs` | `card1-eDP-1` reported `15.3 in`, `DPMSOn: true`; fell back to connector name when `0xFC` descriptor absent. |
| **`SessionSensor` & `LifecycleWatcher`** | `godbus/dbus/v5` (pure Go) | `0.079%` / `1.00%` | `8.51–13.09 MB` | `756.7 µs` / `68,912 B` / `1,939 allocs` | `user="<active-user>"`, `isAFK=false`, `PrepareForSleep` subscribed cleanly. |
| **`PrintSensor` (CUPS)** | Stdlib `net/http` IPP over Unix socket | `0.079%` / `1.00%` | `8.51–13.09 MB` | `13.8 ms` / `11,619 B` / `153 allocs` | Returned job deltas without reading `job-name`. |
| **Combined `LinuxSensorSuite`** | **Pure Go (`godbus/dbus/v5` + stdlib)** | **`0.079%` avg / `1.00%` peak** | **`8.51 → 13.09 MB` (`11.76 MB` avg)** | **`7.36 ms` / `155,371 B` / `2,255 allocs`** | `CGO_ENABLED=0 go build ./internal/...` passes. Beats 1% avg / 5% peak ceilings at 2.5× stricter `2s` cadence. |

> **Separate tray RSS observation:** Measured over 30 s idle, `ecometrics tray` used `0.067%` avg / `2.00%` peak CPU and **`50.84–53.09 MB` RSS (`52.26 MB` avg)** because the unified binary links Wails/WebKitGTK (tracked as a trade-off in [ADR-10](ADR-10-unified-binary-vanilla-wails-ui.md)).

## Decision
Use **pure Go stdlib** for DMI/CPU/Display/CUPS and **`godbus/dbus/v5`** for `systemd-logind` plus desktop idle/inhibit D-Bus signals:

- **`CpuSensor`:** Reads `/sys/class/powercap/intel-rapl:*` (`package-*`), falling back to `intel-rapl-mmio:*` and `/sys/class/hwmon/hwmon*` (`amd_energy` `Esocket*`), returning `nil` (never `0.0`) when unreadable.
- **`DisplaySensor`:** Direct DRM sysfs + minimal EDID parser with SHA-256 hash caching.
- **`SessionSensor` & `LifecycleWatcher`:** `systemd-logind` over system D-Bus (`LockedHint`, `IdleHint`, `PrepareForSleep`), supplemented by a cross-distro `UserIdleProbe` (`org.gnome.Mutter.IdleMonitor`, `org.freedesktop.ScreenSaver`, idle inhibition, `xprintidle` fallback) sent from the unprivileged tray via `POST /v1/session/activity`.
- **`PrintSensor`:** Minimal pure-Go IPP over `/run/cups/cups.sock`, omitting `job-name`.

## Consequences
- **Positive:** Verified empirical margins (> 12× under avg CPU ceiling, > 5× under peak CPU ceiling), zero `cgo` inside `internal/...`, and real cross-distro compatibility.
- **Trade-off:** Tray-assisted idle probing is needed because a `root` daemon cannot reliably read user-session X11/Wayland idle state on all window managers.
