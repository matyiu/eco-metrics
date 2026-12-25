package app

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/ipc"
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

func TestAgentBootstrapServesIPCAndHandlesStop(t *testing.T) {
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
		PrivilegeMode:  domain.PrivilegeUnprivilegedFallback,
		Paths:          &paths,
		ReadHardware:   func() domain.HardwareProfile { return domain.HardwareProfile{CPUModel: "Ryzen 7"} },
		ReadSMBIOS:     func() (string, error) { return "", errors.New("denied") },
		ReadMachineID:  func() (string, error) { return "machine-ipc", nil },
		TickInterval:   20 * time.Millisecond,
		WindowInterval: 40 * time.Millisecond,
	})

	done := make(chan error, 1)
	go func() {
		done <- b.Start(context.Background())
	}()

	deadline := time.Now().Add(2 * time.Second)
	for b.State() != domain.StateRunning && time.Now().Before(deadline) {
		time.Sleep(5 * time.Millisecond)
	}
	if b.State() != domain.StateRunning {
		t.Fatalf("expected RUNNING state, got %s", b.State())
	}

	client := ipc.NewClient(paths.IPCSocket, 2*time.Second)
	ctx := context.Background()

	// Wait for Collector to freeze at least one event into bbolt outbox.db.
	var st domain.AgentStatus
	var err error
	waitPending := time.Now().Add(2 * time.Second)
	for time.Now().Before(waitPending) {
		st, err = client.Status(ctx)
		if err != nil {
			t.Fatalf("IPC Status: %v", err)
		}
		if st.PendingCount >= 1 {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}
	if st.State != domain.StateRunning {
		t.Fatalf("expected RUNNING via IPC, got %s", st.State)
	}
	if st.PendingCount < 1 || st.OldestPendingAt == nil {
		t.Fatalf("expected pendingCount >= 1 and oldestPendingAt set from bbolt outbox, got %+v", st)
	}

	newSec := 180
	patched, err := client.PatchConfig(ctx, domain.ConfigPatch{AFKThresholdSec: &newSec})
	if err != nil || patched.Config.AFKThresholdSec != 180 {
		t.Fatalf("IPC PatchConfig: %+v, err=%v", patched, err)
	}

	persisted, err := store.Load()
	if err != nil || persisted.AFKThresholdSec != 180 {
		t.Fatalf("expected patched config persisted atomically, got %+v (err=%v)", persisted, err)
	}

	if _, err := client.SetPaused(ctx, true); err != nil {
		t.Fatalf("IPC SetPaused: %v", err)
	}
	if st2, err := client.Status(ctx); err != nil || st2.State != domain.StatePaused {
		t.Fatalf("expected PAUSED via IPC, got %+v (err=%v)", st2, err)
	}

	if _, err := client.TriggerSync(ctx); err != nil {
		t.Fatalf("IPC TriggerSync: %v", err)
	}

	if _, err := client.Stop(ctx); err != nil {
		t.Fatalf("IPC Stop: %v", err)
	}

	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("expected clean exit after IPC Stop, got: %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for AgentBootstrap to exit after IPC Stop")
	}
}

func TestAgentBootstrapFirstRunHandoff(t *testing.T) {
	dir := t.TempDir()
	paths := outbox.Paths{
		ConfigFile:   filepath.Join(dir, "config.json"),
		DeviceIDFile: filepath.Join(dir, "device_id"),
		OutboxDB:     filepath.Join(dir, "outbox.db"),
		IPCSocket:    filepath.Join(dir, "agent.sock"),
	}

	store := outbox.NewConfigStore(paths.ConfigFile)
	exists, err := store.Exists()
	if err != nil || exists {
		t.Fatalf("expected config not to exist initially, exists=%v err=%v", exists, err)
	}

	newOpts := func() BootstrapOptions {
		return BootstrapOptions{
			PrivilegeMode: domain.PrivilegeUnprivilegedFallback,
			Paths:         &paths,
			ReadHardware:  func() domain.HardwareProfile { return domain.HardwareProfile{CPUModel: "Test CPU"} },
			ReadSMBIOS:    func() (string, error) { return "", errors.New("denied") },
			ReadMachineID: func() (string, error) { return "machine-firstrun", nil },
		}
	}

	b1 := NewAgentBootstrap(newOpts())
	if err := b1.Start(context.Background()); !errors.Is(err, outbox.ErrConfigNotFound) {
		t.Fatalf("expected ErrConfigNotFound before setup, got %v", err)
	}

	if err := store.Save(domain.DefaultAgentConfig()); err != nil {
		t.Fatalf("simulate setup save: %v", err)
	}
	if exists, err := store.Exists(); err != nil || !exists {
		t.Fatalf("expected config to exist after setup save, exists=%v err=%v", exists, err)
	}

	b2 := NewAgentBootstrap(newOpts())
	done := make(chan error, 1)
	go func() {
		done <- b2.Start(context.Background())
	}()

	deadline := time.Now().Add(2 * time.Second)
	for b2.State() != domain.StateRunning && time.Now().Before(deadline) {
		time.Sleep(5 * time.Millisecond)
	}
	if b2.State() != domain.StateRunning {
		t.Fatalf("expected RUNNING after setup, got %s", b2.State())
	}

	client := ipc.NewClient(paths.IPCSocket, 2*time.Second)
	st, err := client.Status(context.Background())
	if err != nil || st.State != domain.StateRunning {
		t.Fatalf("expected RUNNING via IPC after setup, got %+v (err=%v)", st, err)
	}
	if _, err := client.Stop(context.Background()); err != nil {
		t.Fatalf("IPC Stop: %v", err)
	}
	if err := <-done; err != nil {
		t.Fatalf("expected clean exit after Stop, got %v", err)
	}
}
