package linux

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"os"
	"strings"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

const (
	// DefaultCPUInfoPath is the standard Linux procfs CPU descriptor path.
	DefaultCPUInfoPath = "/proc/cpuinfo"
	// DefaultSMBIOSUUIDPath is the standard Linux DMI product UUID path (typically root-only).
	DefaultSMBIOSUUIDPath = "/sys/class/dmi/id/product_uuid"
	// DefaultMachineIDPath is the standard systemd machine-id path.
	DefaultMachineIDPath = "/etc/machine-id"
)

// ErrPlaceholderID indicates a hardware identifier matched a known dummy/OEM placeholder.
var ErrPlaceholderID = errors.New("hardware identifier is a known placeholder")

var smbiosDenylist = map[string]struct{}{
	"":                                     {},
	"00000000-0000-0000-0000-000000000000": {},
	"ffffffff-ffff-ffff-ffff-ffffffffffff": {},
	"03000200-0400-0500-0006-000700080009": {},
	"to be filled by o.e.m.":               {},
	"default string":                       {},
	"not specified":                        {},
	"not applicable":                       {},
	"none":                                 {},
	"system product name":                  {},
}

// ReadHardwareProfile probes static CPU metadata once from cpuinfoPath.
// It degrades gracefully to "unknown" when the file cannot be read.
func ReadHardwareProfile(cpuinfoPath string) domain.HardwareProfile {
	if cpuinfoPath == "" {
		cpuinfoPath = DefaultCPUInfoPath
	}

	data, err := os.ReadFile(cpuinfoPath)
	if err != nil {
		return domain.HardwareProfile{CPUModel: "unknown"}
	}

	scanner := bufio.NewScanner(bytes.NewReader(data))
	for scanner.Scan() {
		line := scanner.Text()
		key, val, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		k := strings.TrimSpace(key)
		if k == "model name" || k == "Model" {
			model := strings.TrimSpace(val)
			if model != "" {
				return domain.HardwareProfile{CPUModel: model}
			}
		}
	}
	return domain.HardwareProfile{CPUModel: "unknown"}
}

// ReadSMBIOSUUID reads and filters the DMI product UUID against known OEM placeholders.
func ReadSMBIOSUUID(path string) (string, error) {
	if path == "" {
		path = DefaultSMBIOSUUIDPath
	}

	data, err := os.ReadFile(path)
	if err != nil {
		return "", fmt.Errorf("read SMBIOS UUID %q: %w", path, err)
	}

	raw := strings.TrimSpace(string(data))
	if _, denied := smbiosDenylist[strings.ToLower(raw)]; denied {
		return "", fmt.Errorf("%w: %q", ErrPlaceholderID, raw)
	}
	return raw, nil
}

// ReadMachineID reads the non-empty machine identifier from /etc/machine-id.
func ReadMachineID(path string) (string, error) {
	if path == "" {
		path = DefaultMachineIDPath
	}

	data, err := os.ReadFile(path)
	if err != nil {
		return "", fmt.Errorf("read machine-id %q: %w", path, err)
	}

	raw := strings.TrimSpace(string(data))
	if raw == "" {
		return "", fmt.Errorf("%w: empty machine-id", ErrPlaceholderID)
	}
	return raw, nil
}
