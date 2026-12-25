package outbox

import (
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

func TestConfigStoreMissingReturnsErrConfigNotFound(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	store := NewConfigStore(path)

	_, err := store.Load()
	if !errors.Is(err, ErrConfigNotFound) {
		t.Fatalf("expected ErrConfigNotFound, got: %v", err)
	}

	if _, statErr := os.Stat(path); !os.IsNotExist(statErr) {
		t.Fatalf("expected Load not to create config.json on first run, stat err=%v", statErr)
	}
}

func TestConfigStoreSaveAndLoadRoundTrip(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	store := NewConfigStore(path)

	override := "dev-override-123"
	want := domain.AgentConfig{
		GatewayURL:       "http://localhost:3001",
		ClientID:         "demo-tenant-01",
		AFKThresholdSec:  180,
		DeviceIDOverride: &override,
		LogLevel:         domain.LogLevelDebug,
	}

	if err := store.Save(want); err != nil {
		t.Fatalf("Save failed: %v", err)
	}

	got, err := store.Load()
	if err != nil {
		t.Fatalf("Load failed: %v", err)
	}

	if got.GatewayURL != want.GatewayURL ||
		got.ClientID != want.ClientID ||
		got.AFKThresholdSec != want.AFKThresholdSec ||
		got.LogLevel != want.LogLevel ||
		got.DeviceIDOverride == nil || *got.DeviceIDOverride != override {
		t.Fatalf("round-trip mismatch: got %+v, want %+v", got, want)
	}
}

func TestConfigStoreRejectsInvalidConfig(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	store := NewConfigStore(path)

	bad := domain.DefaultAgentConfig()
	bad.ClientID = ""
	if err := store.Save(bad); err == nil {
		t.Fatal("expected Save to reject invalid config")
	}

	if err := os.WriteFile(path, []byte(`{"gatewayUrl":"ftp://bad","clientId":"","afkThresholdSec":0,"logLevel":"info"}`), 0o600); err != nil {
		t.Fatalf("seed invalid file failed: %v", err)
	}
	if _, err := store.Load(); err == nil {
		t.Fatal("expected Load to reject invalid config file")
	}
}

func TestApplyEnvOverrides(t *testing.T) {
	env := map[string]string{
		"ECOM_GATEWAY_URL":       "https://gw.local:8443",
		"ECOM_CLIENT_ID":         "tenant-env",
		"ECOM_AFK_THRESHOLD_SEC": "240",
		"ECOM_DEVICE_ID":         "env-dev-9",
		"ECOM_LOG_LEVEL":         "DEBUG",
	}
	lookup := func(k string) (string, bool) {
		v, ok := env[k]
		return v, ok
	}

	got, err := ApplyEnvOverrides(domain.DefaultAgentConfig(), lookup)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if got.GatewayURL != "https://gw.local:8443" ||
		got.ClientID != "tenant-env" ||
		got.AFKThresholdSec != 240 ||
		got.DeviceIDOverride == nil || *got.DeviceIDOverride != "env-dev-9" ||
		got.LogLevel != domain.LogLevelDebug {
		t.Fatalf("unexpected overridden config: %+v", got)
	}

	_, err = ApplyEnvOverrides(domain.DefaultAgentConfig(), func(k string) (string, bool) {
		if k == "ECOM_AFK_THRESHOLD_SEC" {
			return "not-a-number", true
		}
		return "", false
	})
	if err == nil {
		t.Fatal("expected error for non-integer ECOM_AFK_THRESHOLD_SEC")
	}
}
