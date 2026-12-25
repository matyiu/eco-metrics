package app

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/outbox"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

func TestAgentBootstrapMissingConfigReturnsErrConfigNotFound(t *testing.T) {
	dir := t.TempDir()
	paths := outbox.Paths{
		ConfigFile:   filepath.Join(dir, "config.json"),
		DeviceIDFile: filepath.Join(dir, "device_id"),
		OutboxDB:     filepath.Join(dir, "outbox.db"),
		IPCSocket:    filepath.Join(dir, "agent.sock"),
	}

	b := NewAgentBootstrap(BootstrapOptions{
		PrivilegeMode: domain.PrivilegeUnprivilegedFallback,
		Paths:         &paths,
		ReadHardware:  func() domain.HardwareProfile { return domain.HardwareProfile{CPUModel: "Test CPU"} },
		ReadSMBIOS:    func() (string, error) { return "", errors.New("denied") },
		ReadMachineID: func() (string, error) { return "test-machine-id", nil },
	})

	err := b.Start(context.Background())
	if !errors.Is(err, outbox.ErrConfigNotFound) {
		t.Fatalf("expected ErrConfigNotFound, got: %v", err)
	}
	if b.State() != domain.StateStopped {
		t.Fatalf("expected STOPPED state, got %s", b.State())
	}
}

func TestAgentBootstrapStartsAndStopsCleanly(t *testing.T) {
	dir := t.TempDir()
	paths := outbox.Paths{
		ConfigFile:   filepath.Join(dir, "config.json"),
		DeviceIDFile: filepath.Join(dir, "device_id"),
		OutboxDB:     filepath.Join(dir, "outbox.db"),
		IPCSocket:    filepath.Join(dir, "agent.sock"),
	}

	store := outbox.NewConfigStore(paths.ConfigFile)
	if err := store.Save(domain.DefaultAgentConfig()); err != nil {
		t.Fatalf("seed config: %v", err)
	}

	b := NewAgentBootstrap(BootstrapOptions{
		PrivilegeMode: domain.PrivilegeUnprivilegedFallback,
		Paths:         &paths,
		LookupEnv: func(k string) (string, bool) {
			if k == "ECOM_CLIENT_ID" {
				return "env-tenant", true
			}
			return "", false
		},
		ReadHardware:  func() domain.HardwareProfile { return domain.HardwareProfile{CPUModel: "Ryzen 7"} },
		ReadSMBIOS:    func() (string, error) { return "", errors.New("denied") },
		ReadMachineID: func() (string, error) { return "machine-abc", nil },
		Verbose:       true,
	})

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() {
		done <- b.Start(ctx)
	}()

	deadline := time.Now().Add(2 * time.Second)
	for b.State() != domain.StateRunning && time.Now().Before(deadline) {
		time.Sleep(5 * time.Millisecond)
	}
	if b.State() != domain.StateRunning {
		t.Fatalf("expected RUNNING state, got %s", b.State())
	}

	cancel()
	if err := <-done; err != nil {
		t.Fatalf("expected nil error on clean stop, got: %v", err)
	}
	if b.State() != domain.StateStopped {
		t.Fatalf("expected STOPPED state after cancel, got %s", b.State())
	}
	if b.Config().ClientID != "env-tenant" {
		t.Fatalf("expected env override clientId, got %q", b.Config().ClientID)
	}
	if b.Config().LogLevel != domain.LogLevelDebug {
		t.Fatalf("expected verbose flag to force debug log level, got %s", b.Config().LogLevel)
	}
	if b.Hardware().CPUModel != "Ryzen 7" {
		t.Fatalf("expected CPUModel Ryzen 7, got %q", b.Hardware().CPUModel)
	}
	if b.Identity().DeviceID == "" {
		t.Fatal("expected resolved DeviceID to be non-empty")
	}
}
