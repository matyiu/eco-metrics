package outbox

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

func TestResolvePathsRoot(t *testing.T) {
	paths, err := ResolvePaths(domain.PrivilegeRoot)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if paths.ConfigFile != "/etc/ecometrics/config.json" {
		t.Errorf("unexpected ConfigFile: %s", paths.ConfigFile)
	}
	if paths.DeviceIDFile != "/var/lib/ecometrics/device_id" {
		t.Errorf("unexpected DeviceIDFile: %s", paths.DeviceIDFile)
	}
	if paths.OutboxDB != "/var/lib/ecometrics/outbox.db" {
		t.Errorf("unexpected OutboxDB: %s", paths.OutboxDB)
	}
	if paths.IPCSocket != "/run/ecometrics/agent.sock" {
		t.Errorf("unexpected IPCSocket: %s", paths.IPCSocket)
	}
}

func TestResolvePathsUnprivilegedXDG(t *testing.T) {
	cfgDir := t.TempDir()
	stateDir := t.TempDir()
	runDir := t.TempDir()

	t.Setenv("XDG_CONFIG_HOME", cfgDir)
	t.Setenv("XDG_STATE_HOME", stateDir)
	t.Setenv("XDG_RUNTIME_DIR", runDir)

	paths, err := ResolvePaths(domain.PrivilegeUnprivilegedFallback)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if paths.ConfigFile != filepath.Join(cfgDir, "ecometrics", "config.json") {
		t.Errorf("unexpected ConfigFile: %s", paths.ConfigFile)
	}
	if paths.DeviceIDFile != filepath.Join(stateDir, "ecometrics", "device_id") {
		t.Errorf("unexpected DeviceIDFile: %s", paths.DeviceIDFile)
	}
	if paths.OutboxDB != filepath.Join(stateDir, "ecometrics", "outbox.db") {
		t.Errorf("unexpected OutboxDB: %s", paths.OutboxDB)
	}
	if paths.IPCSocket != filepath.Join(runDir, "ecometrics", "agent.sock") {
		t.Errorf("unexpected IPCSocket: %s", paths.IPCSocket)
	}
}

func TestWriteFileAtomic(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "nested", "config.json")

	if err := WriteFileAtomic(target, []byte(`{"v":1}`), 0o600); err != nil {
		t.Fatalf("first write failed: %v", err)
	}
	if err := WriteFileAtomic(target, []byte(`{"v":2}`), 0o600); err != nil {
		t.Fatalf("overwrite failed: %v", err)
	}

	got, err := os.ReadFile(target)
	if err != nil {
		t.Fatalf("read target failed: %v", err)
	}
	if string(got) != `{"v":2}` {
		t.Fatalf("expected updated contents, got %q", string(got))
	}

	if _, err := os.Stat(target + ".tmp"); !os.IsNotExist(err) {
		t.Fatalf("expected temp file to be cleaned up, got err=%v", err)
	}
}
