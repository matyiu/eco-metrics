package linux

import (
	"math"
	"os"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

func writeRAPLDomain(t *testing.T, base, dirName, domainName string, energyUJ, maxRangeUJ uint64, perm os.FileMode) {
	t.Helper()
	dir := filepath.Join(base, dirName)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("mkdir %s: %v", dir, err)
	}
	if err := os.WriteFile(filepath.Join(dir, "name"), []byte(domainName+"\n"), 0o644); err != nil {
		t.Fatalf("write name: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "energy_uj"), []byte(strconv.FormatUint(energyUJ, 10)+"\n"), perm); err != nil {
		t.Fatalf("write energy_uj: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "max_energy_range_uj"), []byte(strconv.FormatUint(maxRangeUJ, 10)+"\n"), 0o644); err != nil {
		t.Fatalf("write max_energy_range_uj: %v", err)
	}
}

func TestCpuSensor_FiltersPackageDomainsAndComputesWatts(t *testing.T) {
	base := t.TempDir()
	// Package 0 + sub-zones (core/uncore) + psys (must all be ignored except package-*).
	writeRAPLDomain(t, base, "intel-rapl:0", "package-0", 10_000_000, 100_000_000, 0o644)
	writeRAPLDomain(t, base, "intel-rapl:0:0", "core", 8_000_000, 100_000_000, 0o644)
	writeRAPLDomain(t, base, "intel-rapl:0:1", "uncore", 1_000_000, 100_000_000, 0o644)
	writeRAPLDomain(t, base, "intel-rapl:1", "psys", 25_000_000, 100_000_000, 0o644)
	writeRAPLDomain(t, base, "intel-rapl:2", "package-1", 5_000_000, 100_000_000, 0o644)

	sensor := NewCpuSensor(base)
	t0 := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC)

	watts, health := sensor.Sample(t0)
	if watts != nil {
		t.Fatalf("expected nil watts on baseline tick, got %v", *watts)
	}
	if health.Status != domain.SensorStatusOK {
		t.Fatalf("expected OK health on baseline tick, got %+v", health)
	}

	// Advance 2 seconds: package-0 +30 J (15 W), package-1 +10 J (5 W) => 20 W total.
	writeRAPLDomain(t, base, "intel-rapl:0", "package-0", 40_000_000, 100_000_000, 0o644)
	writeRAPLDomain(t, base, "intel-rapl:0:0", "core", 99_000_000, 100_000_000, 0o644)
	writeRAPLDomain(t, base, "intel-rapl:1", "psys", 99_000_000, 100_000_000, 0o644)
	writeRAPLDomain(t, base, "intel-rapl:2", "package-1", 15_000_000, 100_000_000, 0o644)

	watts, health = sensor.Sample(t0.Add(2 * time.Second))
	if watts == nil {
		t.Fatalf("expected non-nil watts on second tick, health=%+v", health)
	}
	if math.Abs(*watts-20.0) > 1e-6 {
		t.Fatalf("expected 20.0 W, got %.6f W", *watts)
	}
	if health.Status != domain.SensorStatusOK {
		t.Fatalf("expected OK health, got %+v", health)
	}
}

func TestCpuSensor_HandlesCounterWrapAround(t *testing.T) {
	base := t.TempDir()
	const maxRange uint64 = 100_000_000
	writeRAPLDomain(t, base, "intel-rapl:0", "package-0", 90_000_000, maxRange, 0o644)

	sensor := NewCpuSensor(base)
	t0 := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC)

	if watts, _ := sensor.Sample(t0); watts != nil {
		t.Fatalf("expected nil on baseline tick")
	}

	// Wrap around past maxRange: (100M - 90M) + 20M = 30M uJ = 30 J over 3 s => 10 W.
	writeRAPLDomain(t, base, "intel-rapl:0", "package-0", 20_000_000, maxRange, 0o644)
	watts, health := sensor.Sample(t0.Add(3 * time.Second))
	if watts == nil {
		t.Fatalf("expected non-nil watts after wrap, health=%+v", health)
	}
	if math.Abs(*watts-10.0) > 1e-6 {
		t.Fatalf("expected 10.0 W after wrap, got %.6f W", *watts)
	}
}

func TestCpuSensor_UnavailableWhenMissingOrNoPackages(t *testing.T) {
	// Missing base directory.
	sensor := NewCpuSensor(filepath.Join(t.TempDir(), "does-not-exist"))
	watts, health := sensor.Sample(time.Now())
	if watts != nil || health.Status != domain.SensorStatusUnavailable {
		t.Fatalf("expected nil + UNAVAILABLE for missing dir, got watts=%v health=%+v", watts, health)
	}

	// Directory present, but only sub-zone / psys domains.
	base := t.TempDir()
	writeRAPLDomain(t, base, "intel-rapl:1", "psys", 1_000_000, 100_000_000, 0o644)
	sensor = NewCpuSensor(base)
	watts, health = sensor.Sample(time.Now())
	if watts != nil || health.Status != domain.SensorStatusUnavailable {
		t.Fatalf("expected nil + UNAVAILABLE when no package domains exist, got watts=%v health=%+v", watts, health)
	}
}

func TestCpuSensor_UnavailableWhenEnergyUnreadable(t *testing.T) {
	base := t.TempDir()
	dir := filepath.Join(base, "intel-rapl:0")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "name"), []byte("package-0\n"), 0o644); err != nil {
		t.Fatalf("write name: %v", err)
	}
	// Omit energy_uj to simulate unreadable counter cleanly across root and non-root test runners.
	sensor := NewCpuSensor(base)
	watts, health := sensor.Sample(time.Now())
	if watts != nil || health.Status != domain.SensorStatusUnavailable {
		t.Fatalf("expected nil + UNAVAILABLE when energy_uj unreadable, got watts=%v health=%+v", watts, health)
	}
}

func TestCpuSensor_FallsBackToMMIO(t *testing.T) {
	base := t.TempDir()
	writeRAPLDomain(t, base, "intel-rapl-mmio:0", "package-0", 10_000_000, 100_000_000, 0o644)

	sensor := NewCpuSensorWithPaths(base, "")
	t0 := time.Date(2026, 12, 27, 12, 0, 0, 0, time.UTC)
	if watts, health := sensor.Sample(t0); watts != nil || health.Status != domain.SensorStatusOK {
		t.Fatalf("expected nil + OK on MMIO baseline, got watts=%v health=%+v", watts, health)
	}

	writeRAPLDomain(t, base, "intel-rapl-mmio:0", "package-0", 22_000_000, 100_000_000, 0o644)
	watts, health := sensor.Sample(t0.Add(2 * time.Second))
	if watts == nil || health.Status != domain.SensorStatusOK {
		t.Fatalf("expected non-nil + OK from MMIO fallback, got watts=%v health=%+v", watts, health)
	}
	if math.Abs(*watts-6.0) > 1e-6 {
		t.Fatalf("expected 6.0 W from MMIO fallback, got %.6f W", *watts)
	}
}

func TestCpuSensor_FallsBackToAMDEnergyHwmon(t *testing.T) {
	hwmon := t.TempDir()
	dir := filepath.Join(hwmon, "hwmon3")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("mkdir hwmon3: %v", err)
	}
	write := func(name, val string) {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(val+"\n"), 0o644); err != nil {
			t.Fatalf("write %s: %v", name, err)
		}
	}
	write("name", "amd_energy")
	// Core counter (must be ignored when Esocket* exists)
	write("energy1_label", "Ecore000")
	write("energy1_input", "5000000")
	// Socket counter
	write("energy2_label", "Esocket0")
	write("energy2_input", "10000000")

	sensor := NewCpuSensorWithPaths(filepath.Join(t.TempDir(), "missing-powercap"), hwmon)
	t0 := time.Date(2026, 12, 27, 12, 0, 0, 0, time.UTC)
	if watts, health := sensor.Sample(t0); watts != nil || health.Status != domain.SensorStatusOK {
		t.Fatalf("expected nil + OK on amd_energy baseline, got watts=%v health=%+v", watts, health)
	}

	write("energy1_input", "99000000")
	write("energy2_input", "35000000")
	watts, health := sensor.Sample(t0.Add(2 * time.Second))
	if watts == nil || health.Status != domain.SensorStatusOK {
		t.Fatalf("expected non-nil + OK from amd_energy fallback, got watts=%v health=%+v", watts, health)
	}
	if math.Abs(*watts-12.5) > 1e-6 {
		t.Fatalf("expected 12.5 W from amd_energy Esocket0 only, got %.6f W", *watts)
	}
}
