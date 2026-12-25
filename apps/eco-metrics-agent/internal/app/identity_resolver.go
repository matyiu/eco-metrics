package app

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"log/slog"
	"os"
	"strings"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/outbox"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

// DeviceIdentityResolver implements read-or-create host identity resolution
// without leaking raw hardware identifiers or source enums into domain types.
type DeviceIdentityResolver struct {
	deviceIDFile  string
	readSMBIOS    func() (string, error)
	readMachineID func() (string, error)
	hostname      func() (string, error)
	logger        *slog.Logger
}

// NewDeviceIdentityResolver constructs a resolver with explicit probe callbacks.
func NewDeviceIdentityResolver(
	deviceIDFile string,
	readSMBIOS func() (string, error),
	readMachineID func() (string, error),
	logger *slog.Logger,
) *DeviceIdentityResolver {
	if logger == nil {
		logger = slog.Default()
	}
	return &DeviceIdentityResolver{
		deviceIDFile:  deviceIDFile,
		readSMBIOS:    readSMBIOS,
		readMachineID: readMachineID,
		hostname:      os.Hostname,
		logger:        logger,
	}
}

// Resolve computes an immutable DeviceIdentity once at startup using strict precedence:
// deviceIdOverride -> persisted device_id -> SHA-256(SMBIOS) -> SHA-256(machine-id) -> UUIDv4.
func (r *DeviceIdentityResolver) Resolve(cfg domain.AgentConfig, mode domain.PrivilegeMode) (domain.DeviceIdentity, error) {
	hostname := "unknown"
	if r.hostname != nil {
		if h, err := r.hostname(); err == nil && strings.TrimSpace(h) != "" {
			hostname = strings.TrimSpace(h)
		}
	}

	// 1. Explicit config override (never overwrites persisted device_id).
	if cfg.DeviceIDOverride != nil && strings.TrimSpace(*cfg.DeviceIDOverride) != "" {
		id := strings.TrimSpace(*cfg.DeviceIDOverride)
		r.logger.Info("resolved device identity", "source", "override", "privilegeMode", mode)
		return domain.DeviceIdentity{DeviceID: id, Hostname: hostname}, nil
	}

	// 2. Persisted device_id file (read-or-create).
	if data, err := os.ReadFile(r.deviceIDFile); err == nil {
		if persisted := strings.TrimSpace(string(data)); persisted != "" {
			r.logger.Info("resolved device identity", "source", "persisted", "privilegeMode", mode)
			return domain.DeviceIdentity{DeviceID: persisted, Hostname: hostname}, nil
		}
	}

	// 3. First-run derivation: SMBIOS UUID -> machine-id -> generated UUIDv4.
	var (
		derivedID string
		source    string
	)
	if r.readSMBIOS != nil {
		if raw, err := r.readSMBIOS(); err == nil && strings.TrimSpace(raw) != "" {
			derivedID = hashSHA256(raw)
			source = "smbios_sha256"
		}
	}
	if derivedID == "" && r.readMachineID != nil {
		if raw, err := r.readMachineID(); err == nil && strings.TrimSpace(raw) != "" {
			derivedID = hashSHA256(raw)
			source = "machine_id_sha256"
		}
	}
	if derivedID == "" {
		id, err := generateUUIDv4()
		if err != nil {
			return domain.DeviceIdentity{}, fmt.Errorf("generate fallback UUIDv4: %w", err)
		}
		derivedID = id
		source = "generated_uuid"
	}

	if err := outbox.WriteFileAtomic(r.deviceIDFile, []byte(derivedID+"\n"), 0o600); err != nil {
		return domain.DeviceIdentity{}, fmt.Errorf("persist device_id %q: %w", r.deviceIDFile, err)
	}

	r.logger.Info("resolved and persisted device identity", "source", source, "privilegeMode", mode)
	return domain.DeviceIdentity{DeviceID: derivedID, Hostname: hostname}, nil
}

func hashSHA256(raw string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(raw)))
	return hex.EncodeToString(sum[:])
}

func generateUUIDv4() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	b[6] = (b[6] & 0x0f) | 0x40 // RFC 4122 version 4
	b[8] = (b[8] & 0x3f) | 0x80 // RFC 4122 variant 10
	return fmt.Sprintf("%08x-%04x-%04x-%04x-%012x",
		b[0:4], b[4:6], b[6:8], b[8:10], b[10:16]), nil
}
