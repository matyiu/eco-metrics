package app

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

func TestDeviceIdentityResolverPrecedence(t *testing.T) {
	t.Run("override takes priority and does not overwrite disk", func(t *testing.T) {
		idFile := filepath.Join(t.TempDir(), "device_id")
		override := "explicit-override-id"
		cfg := domain.DefaultAgentConfig()
		cfg.DeviceIDOverride = &override

		r := NewDeviceIdentityResolver(idFile,
			func() (string, error) { return "raw-smbios", nil },
			func() (string, error) { return "raw-machine", nil },
			nil,
		)

		got, err := r.Resolve(cfg, domain.PrivilegeRoot)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if got.DeviceID != override {
			t.Fatalf("expected override %q, got %q", override, got.DeviceID)
		}
		if _, statErr := os.Stat(idFile); !os.IsNotExist(statErr) {
			t.Fatalf("expected override not to write device_id file, stat err=%v", statErr)
		}
	})

	t.Run("persisted id is reused before hardware probes", func(t *testing.T) {
		idFile := filepath.Join(t.TempDir(), "device_id")
		if err := os.WriteFile(idFile, []byte("persisted-id-xyz\n"), 0o600); err != nil {
			t.Fatalf("seed device_id: %v", err)
		}

		smbiosCalled := false
		r := NewDeviceIdentityResolver(idFile,
			func() (string, error) { smbiosCalled = true; return "raw-smbios", nil },
			func() (string, error) { return "raw-machine", nil },
			nil,
		)

		got, err := r.Resolve(domain.DefaultAgentConfig(), domain.PrivilegeRoot)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if got.DeviceID != "persisted-id-xyz" {
			t.Fatalf("expected persisted-id-xyz, got %q", got.DeviceID)
		}
		if smbiosCalled {
			t.Fatal("expected hardware probes not to run when persisted id exists")
		}
	})

	t.Run("smbios uuid is sha256-hashed and persisted", func(t *testing.T) {
		idFile := filepath.Join(t.TempDir(), "device_id")
		raw := "4C4C4544-0050-4B10-8036-B2C04F4E3233"
		sum := sha256.Sum256([]byte(raw))
		want := hex.EncodeToString(sum[:])

		r := NewDeviceIdentityResolver(idFile,
			func() (string, error) { return raw, nil },
			func() (string, error) { return "raw-machine", nil },
			nil,
		)

		got, err := r.Resolve(domain.DefaultAgentConfig(), domain.PrivilegeRoot)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if got.DeviceID != want {
			t.Fatalf("expected %q, got %q", want, got.DeviceID)
		}
		if strings.Contains(got.DeviceID, raw) {
			t.Fatal("raw SMBIOS UUID must never be returned unhashed")
		}

		disk, err := os.ReadFile(idFile)
		if err != nil {
			t.Fatalf("expected persisted device_id file: %v", err)
		}
		if strings.TrimSpace(string(disk)) != want {
			t.Fatalf("persisted mismatch: got %q, want %q", string(disk), want)
		}
	})

	t.Run("falls back to hashed machine-id when smbios unavailable", func(t *testing.T) {
		idFile := filepath.Join(t.TempDir(), "device_id")
		rawMachine := "a1b2c3d4e5f6"
		sum := sha256.Sum256([]byte(rawMachine))
		want := hex.EncodeToString(sum[:])

		r := NewDeviceIdentityResolver(idFile,
			func() (string, error) { return "", errors.New("permission denied") },
			func() (string, error) { return rawMachine, nil },
			nil,
		)

		got, err := r.Resolve(domain.DefaultAgentConfig(), domain.PrivilegeUnprivilegedFallback)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if got.DeviceID != want {
			t.Fatalf("expected %q, got %q", want, got.DeviceID)
		}
	})

	t.Run("falls back to generated UUIDv4 when all probes fail", func(t *testing.T) {
		idFile := filepath.Join(t.TempDir(), "device_id")
		r := NewDeviceIdentityResolver(idFile,
			func() (string, error) { return "", errors.New("denied") },
			func() (string, error) { return "", errors.New("missing") },
			nil,
		)

		got, err := r.Resolve(domain.DefaultAgentConfig(), domain.PrivilegeUnprivilegedFallback)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if len(got.DeviceID) != 36 || strings.Count(got.DeviceID, "-") != 4 {
			t.Fatalf("expected UUIDv4 shape, got %q", got.DeviceID)
		}
	})
}
