package main

// NOTE: Transitional installer for local testing purposes only.
// This subcommand will be replaced or superseded once the final Linux
// distribution/packaging strategy (e.g., .deb, .rpm, PKGBUILD, or nfpm) is decided.

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"strconv"
	"strings"
)

const (
	installedBinaryPath = "/usr/local/bin/ecometrics"
	systemdUnitPath     = "/etc/systemd/system/ecometrics-agent.service"
	xdgAutostartPath    = "/etc/xdg/autostart/ecometrics-tray.desktop"
	ecometricsGroupName = "ecometrics"
	etcDir              = "/etc/ecometrics"
	varLibDir           = "/var/lib/ecometrics"
)

func runInstall(args []string) int {
	fs := flag.NewFlagSet("install", flag.ContinueOnError)
	windowInterval := fs.Int("window-interval", 0, "optional ECOM_WINDOW_INTERVAL_SEC for testing (0 = default 300s)")
	noStart := fs.Bool("no-start", false, "install files without enabling/starting the systemd service")
	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	if os.Geteuid() != 0 {
		fmt.Fprintln(os.Stderr, "ecometrics install: must be run as root (e.g., sudo ./ecometrics install)")
		return 1
	}

	exe, err := os.Executable()
	if err != nil {
		fmt.Fprintf(os.Stderr, "ecometrics install: resolve executable: %v\n", err)
		return 1
	}
	if resolved, err := filepath.EvalSymlinks(exe); err == nil {
		exe = resolved
	}

	if err := copyBinaryAtomic(exe, installedBinaryPath); err != nil {
		fmt.Fprintf(os.Stderr, "ecometrics install: install binary: %v\n", err)
		return 1
	}
	fmt.Printf("Installed binary: %s\n", installedBinaryPath)

	gid, err := ensureGroup(ecometricsGroupName)
	if err != nil {
		fmt.Fprintf(os.Stderr, "ecometrics install: ensure group %s: %v\n", ecometricsGroupName, err)
		return 1
	}

	sudoUser := strings.TrimSpace(os.Getenv("SUDO_USER"))
	if sudoUser != "" && sudoUser != "root" {
		if err := runCmd("usermod", "-aG", ecometricsGroupName, sudoUser); err != nil {
			fmt.Fprintf(os.Stderr, "ecometrics install: warn: failed to add %q to %s: %v\n", sudoUser, ecometricsGroupName, err)
		} else {
			fmt.Printf("Added user %q to group %q\n", sudoUser, ecometricsGroupName)
		}
	}

	if err := os.MkdirAll(etcDir, 0o770); err != nil {
		fmt.Fprintf(os.Stderr, "ecometrics install: mkdir %s: %v\n", etcDir, err)
		return 1
	}
	if err := os.Chmod(etcDir, 0o770); err != nil {
		fmt.Fprintf(os.Stderr, "ecometrics install: chmod %s: %v\n", etcDir, err)
		return 1
	}
	if err := os.Chown(etcDir, 0, gid); err != nil {
		fmt.Fprintf(os.Stderr, "ecometrics install: chown %s: %v\n", etcDir, err)
		return 1
	}
	if err := os.MkdirAll(varLibDir, 0o750); err != nil {
		fmt.Fprintf(os.Stderr, "ecometrics install: mkdir %s: %v\n", varLibDir, err)
		return 1
	}

	unitContent := buildSystemdUnit(*windowInterval)
	if err := os.WriteFile(systemdUnitPath, []byte(unitContent), 0o644); err != nil {
		fmt.Fprintf(os.Stderr, "ecometrics install: write systemd unit: %v\n", err)
		return 1
	}
	fmt.Printf("Wrote systemd unit: %s\n", systemdUnitPath)

	if err := os.MkdirAll(filepath.Dir(xdgAutostartPath), 0o755); err != nil {
		fmt.Fprintf(os.Stderr, "ecometrics install: mkdir autostart dir: %v\n", err)
		return 1
	}
	if err := os.WriteFile(xdgAutostartPath, []byte(buildAutostartDesktop()), 0o644); err != nil {
		fmt.Fprintf(os.Stderr, "ecometrics install: write autostart entry: %v\n", err)
		return 1
	}
	fmt.Printf("Wrote tray autostart: %s\n", xdgAutostartPath)

	if err := runCmd("systemctl", "daemon-reload"); err != nil {
		fmt.Fprintf(os.Stderr, "ecometrics install: warn: systemctl daemon-reload failed: %v\n", err)
	}
	if !*noStart {
		if err := runCmd("systemctl", "enable", "--now", "ecometrics-agent.service"); err != nil {
			fmt.Fprintf(os.Stderr, "ecometrics install: warn: failed to enable/start service: %v\n", err)
		} else {
			fmt.Println("Enabled and started ecometrics-agent.service")
		}
	}

	fmt.Println("\nDone (transitional local test install).")
	if sudoUser != "" && sudoUser != "root" {
		fmt.Printf("Note: log out and back in (or run `newgrp %s`) so %q picks up the new group.\n", ecometricsGroupName, sudoUser)
	}
	fmt.Println("Logs:    journalctl -u ecometrics-agent -f")
	fmt.Println("Tray:    ecometrics tray")
	fmt.Println("Remove:  sudo ecometrics uninstall")
	return 0
}

func runUninstall(args []string) int {
	fs := flag.NewFlagSet("uninstall", flag.ContinueOnError)
	purge := fs.Bool("purge", false, "also remove /etc/ecometrics and /var/lib/ecometrics")
	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	if os.Geteuid() != 0 {
		fmt.Fprintln(os.Stderr, "ecometrics uninstall: must be run as root (e.g., sudo ecometrics uninstall)")
		return 1
	}

	_ = runCmd("systemctl", "disable", "--now", "ecometrics-agent.service")
	for _, p := range []string{systemdUnitPath, xdgAutostartPath, installedBinaryPath} {
		if err := os.Remove(p); err != nil && !errors.Is(err, os.ErrNotExist) {
			fmt.Fprintf(os.Stderr, "ecometrics uninstall: warn: remove %s: %v\n", p, err)
		} else if err == nil {
			fmt.Printf("Removed: %s\n", p)
		}
	}
	_ = runCmd("systemctl", "daemon-reload")

	if *purge {
		for _, d := range []string{etcDir, varLibDir} {
			if err := os.RemoveAll(d); err != nil {
				fmt.Fprintf(os.Stderr, "ecometrics uninstall: warn: remove %s: %v\n", d, err)
			} else {
				fmt.Printf("Purged: %s\n", d)
			}
		}
	}

	fmt.Println("Uninstall complete (transitional local test installer).")
	return 0
}

func buildSystemdUnit(windowIntervalSec int) string {
	var b strings.Builder
	b.WriteString(`[Unit]
Description=Eco-Metrics Linux Device Agent (transitional test install)
After=network-online.target dbus.service
Wants=network-online.target

[Service]
Type=simple
ExecStart=/usr/local/bin/ecometrics agent
Restart=on-failure
RestartSec=5
`)
	if windowIntervalSec > 0 {
		fmt.Fprintf(&b, "Environment=ECOM_WINDOW_INTERVAL_SEC=%d\n", windowIntervalSec)
	}
	b.WriteString(`
[Install]
WantedBy=multi-user.target
`)
	return b.String()
}

func buildAutostartDesktop() string {
	return `[Desktop Entry]
Type=Application
Name=Eco-Metrics Tray
Comment=System tray controller for the Eco-Metrics device agent (transitional test install)
Exec=/usr/local/bin/ecometrics tray
Terminal=false
Categories=Utility;
`
}

func ensureGroup(name string) (int, error) {
	if grp, err := user.LookupGroup(name); err == nil {
		return strconv.Atoi(grp.Gid)
	}
	if err := runCmd("groupadd", "--system", name); err != nil {
		return 0, err
	}
	grp, err := user.LookupGroup(name)
	if err != nil {
		return 0, err
	}
	return strconv.Atoi(grp.Gid)
}

func copyBinaryAtomic(src, dst string) error {
	if absSrc, err := filepath.Abs(src); err == nil && absSrc == dst {
		return nil
	}
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer func() { _ = in.Close() }()

	tmp := dst + ".tmp"
	out, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		_ = out.Close()
		_ = os.Remove(tmp)
		return err
	}
	if err := out.Close(); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, dst)
}

func runCmd(name string, args ...string) error {
	cmd := exec.Command(name, args...)
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	return cmd.Run()
}
