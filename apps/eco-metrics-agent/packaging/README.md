# Eco-Metrics Agent — Linux Packaging

Canonical `systemd` service unit and XDG autostart files for `eco-metrics-agent`.
`embed.go` exports both files via `//go:embed` so `ecometrics install` (used by
the CLI and the GUI first-run setup installer via `pkexec`) shares the same
source of truth.

## Privilege Modes & Paths

| Artifact | Root (`systemd` service) — FHS | Non-Root Fallback — XDG |
| :--- | :--- | :--- |
| Config file | `/etc/ecometrics/config.json` (`0770 root:ecometrics`) | `${XDG_CONFIG_HOME:-~/.config}/ecometrics/config.json` |
| Persisted `device_id` | `/var/lib/ecometrics/device_id` | `${XDG_STATE_HOME:-~/.local/state}/ecometrics/device_id` |
| Outbox DB (`bbolt`) | `/var/lib/ecometrics/outbox.db` | `${XDG_STATE_HOME:-~/.local/state}/ecometrics/outbox.db` |
| IPC socket (HTTP/UDS) | `/run/ecometrics/agent.sock` (`0660 root:ecometrics`) | `${XDG_RUNTIME_DIR:-/tmp/ecometrics-$UID}/ecometrics/agent.sock` (`0600`) |

## Manual Installation (Root System Service)

```bash
# 1. Install binary
sudo install -m 0755 bin/ecometrics-<version> /usr/local/bin/ecometrics

# 2. Ensure group and add your desktop user
sudo groupadd --system ecometrics || true
sudo usermod -aG ecometrics "$USER"

# 3. Install systemd daemon unit, tray user service, and XDG autostart
sudo install -m 0644 packaging/ecometrics-agent.service /etc/systemd/system/ecometrics-agent.service
sudo install -m 0644 packaging/ecometrics-tray.service /etc/systemd/user/ecometrics-tray.service
sudo mkdir -p /etc/systemd/user/default.target.wants
sudo ln -sf /etc/systemd/user/ecometrics-tray.service /etc/systemd/user/default.target.wants/ecometrics-tray.service
sudo install -m 0644 packaging/ecometrics-tray.desktop /etc/xdg/autostart/ecometrics-tray.desktop

# 4. Enable and start
sudo systemctl daemon-reload
sudo systemctl enable --now ecometrics-agent.service
```

Log out and back in (or run `newgrp ecometrics`) so your desktop user can access
`/run/ecometrics/agent.sock` and `/etc/ecometrics`.

## Automated Local Installation

- **GUI setup:** Run `ecometrics ui --mode setup` to choose between privileged
  `systemd` installation (`pkexec`) and unprivileged rootless XDG mode.
- **CLI:** `sudo ./ecometrics install` (add `--no-start` or `--user <name>` as
  needed). To remove: `sudo ecometrics uninstall` (add `--purge` to delete
  `/etc/ecometrics` and `/var/lib/ecometrics`).

## Verification & Logs

```bash
systemctl status ecometrics-agent.service
systemctl --user status ecometrics-tray.service
stat -c '%a %U:%G %n' /run/ecometrics/agent.sock /etc/ecometrics
journalctl -u ecometrics-agent -f
```

## Benchmarks (ASR-3)

Run deterministic fixture micro-benchmarks (no root required):

```bash
make bench
```

Run live hardware sensor benchmarks (requires `root` for SMBIOS/RAPL):

```bash
sudo ECOM_BENCH_LIVE=1 go test -bench=Live -benchmem ./internal/adapters/linux/...
```

Build and profile the shortened-cycle workload driver (`tick=2s`, `window=60s`,
`duration=90s`) with `pidstat`:

```bash
make bench-agent
sudo ./bin/bench-agent &
PID=$!
LC_ALL=C pidstat -u -r -h -p "$PID" 1
```
