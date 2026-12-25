package linux

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestReadHardwareProfile(t *testing.T) {
	dir := t.TempDir()
	cpuinfo := filepath.Join(dir, "cpuinfo")
	content := "processor\t: 0\nvendor_id\t: AuthenticAMD\nmodel name\t: AMD Ryzen 7 7840U\n"
	if err := os.WriteFile(cpuinfo, []byte(content), 0o600); err != nil {
		t.Fatalf("write cpuinfo: %v", err)
	}

	profile := ReadHardwareProfile(cpuinfo)
	if profile.CPUModel != "AMD Ryzen 7 7840U" {
		t.Fatalf("expected AMD Ryzen 7 7840U, got %q", profile.CPUModel)
	}

	missing := ReadHardwareProfile(filepath.Join(dir, "missing"))
	if missing.CPUModel != "unknown" {
		t.Fatalf("expected unknown fallback for missing cpuinfo, got %q", missing.CPUModel)
	}
}

func TestReadSMBIOSUUID(t *testing.T) {
	dir := t.TempDir()

	validPath := filepath.Join(dir, "uuid-valid")
	if err := os.WriteFile(validPath, []byte("4C4C4544-0050-4B10-8036-B2C04F4E3233\n"), 0o600); err != nil {
		t.Fatalf("write valid uuid: %v", err)
	}
	got, err := ReadSMBIOSUUID(validPath)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if got != "4C4C4544-0050-4B10-8036-B2C04F4E3233" {
		t.Fatalf("unexpected uuid: %q", got)
	}

	placeholders := []string{
		"00000000-0000-0000-0000-000000000000",
		"FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF",
		"To Be Filled By O.E.M.",
		"Default string",
		"   ",
	}
	for _, p := range placeholders {
		pPath := filepath.Join(dir, "uuid-placeholder")
		if err := os.WriteFile(pPath, []byte(p+"\n"), 0o600); err != nil {
			t.Fatalf("write placeholder: %v", err)
		}
		_, err := ReadSMBIOSUUID(pPath)
		if !errors.Is(err, ErrPlaceholderID) {
			t.Fatalf("expected ErrPlaceholderID for %q, got %v", p, err)
		}
	}
}

func TestReadMachineID(t *testing.T) {
	dir := t.TempDir()

	idPath := filepath.Join(dir, "machine-id")
	if err := os.WriteFile(idPath, []byte("a1b2c3d4e5f6\n"), 0o600); err != nil {
		t.Fatalf("write machine-id: %v", err)
	}
	got, err := ReadMachineID(idPath)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if got != "a1b2c3d4e5f6" {
		t.Fatalf("unexpected machine-id: %q", got)
	}

	emptyPath := filepath.Join(dir, "machine-id-empty")
	if err := os.WriteFile(emptyPath, []byte("\n"), 0o600); err != nil {
		t.Fatalf("write empty machine-id: %v", err)
	}
	if _, err := ReadMachineID(emptyPath); !errors.Is(err, ErrPlaceholderID) {
		t.Fatalf("expected ErrPlaceholderID for empty machine-id, got %v", err)
	}
}
