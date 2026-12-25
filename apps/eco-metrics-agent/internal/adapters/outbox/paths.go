package outbox

import (
	"fmt"
	"os"
	"path/filepath"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

const appDirName = "ecometrics"

// Paths holds the resolved local filesystem locations for AgentDaemon artifacts.
type Paths struct {
	ConfigFile   string
	DeviceIDFile string
	OutboxDB     string
	IPCSocket    string
}

// ResolvePaths computes FHS paths for ROOT mode and XDG paths (zero $HOME dotfiles)
// for UNPRIVILEGED_FALLBACK mode per Contracts - Phase 2 §2.1.
func ResolvePaths(mode domain.PrivilegeMode) (Paths, error) {
	if mode == domain.PrivilegeRoot {
		return Paths{
			ConfigFile:   filepath.Join("/etc", appDirName, "config.json"),
			DeviceIDFile: filepath.Join("/var/lib", appDirName, "device_id"),
			OutboxDB:     filepath.Join("/var/lib", appDirName, "outbox.db"),
			IPCSocket:    filepath.Join("/run", appDirName, "agent.sock"),
		}, nil
	}

	home, err := os.UserHomeDir()
	if err != nil {
		return Paths{}, fmt.Errorf("resolve user home directory: %w", err)
	}

	configBase := os.Getenv("XDG_CONFIG_HOME")
	if configBase == "" {
		configBase = filepath.Join(home, ".config")
	}

	stateBase := os.Getenv("XDG_STATE_HOME")
	if stateBase == "" {
		stateBase = filepath.Join(home, ".local", "state")
	}

	runtimeBase := os.Getenv("XDG_RUNTIME_DIR")
	if runtimeBase == "" {
		runtimeBase = filepath.Join(os.TempDir(), fmt.Sprintf("%s-%d", appDirName, os.Geteuid()))
	}

	return Paths{
		ConfigFile:   filepath.Join(configBase, appDirName, "config.json"),
		DeviceIDFile: filepath.Join(stateBase, appDirName, "device_id"),
		OutboxDB:     filepath.Join(stateBase, appDirName, "outbox.db"),
		IPCSocket:    filepath.Join(runtimeBase, appDirName, "agent.sock"),
	}, nil
}

// ResolveClientPaths selects FHS root paths when running as root OR when a
// root installation is detected (/run/ecometrics/agent.sock or /etc/ecometrics
// exists), allowing user-space tray/UI clients to configure and attach to a
// root-privileged AgentDaemon even during first-run setup before the socket is
// created. Otherwise it falls back to unprivileged XDG paths.
func ResolveClientPaths() (domain.PrivilegeMode, Paths, error) {
	return resolveClientPaths(
		os.Geteuid(),
		filepath.Join("/run", appDirName, "agent.sock"),
		filepath.Join("/etc", appDirName),
	)
}

func resolveClientPaths(euid int, rootSocketPath, rootConfigDir string) (domain.PrivilegeMode, Paths, error) {
	if euid == 0 {
		paths, err := ResolvePaths(domain.PrivilegeRoot)
		return domain.PrivilegeRoot, paths, err
	}
	if _, err := os.Stat(rootSocketPath); err == nil {
		paths, err := ResolvePaths(domain.PrivilegeRoot)
		return domain.PrivilegeRoot, paths, err
	}
	if rootConfigDir != "" {
		if info, err := os.Stat(rootConfigDir); err == nil && info.IsDir() {
			paths, err := ResolvePaths(domain.PrivilegeRoot)
			return domain.PrivilegeRoot, paths, err
		}
	}
	paths, err := ResolvePaths(domain.PrivilegeUnprivilegedFallback)
	return domain.PrivilegeUnprivilegedFallback, paths, err
}
