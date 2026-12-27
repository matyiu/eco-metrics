package linux

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

const (
	// DefaultPowercapPath is the standard Linux sysfs directory for RAPL energy counters
	// (Intel Sandy Bridge+ and AMD Zen/EPYC via intel_rapl_common).
	DefaultPowercapPath = "/sys/class/powercap"
	// DefaultHwmonPath is the standard Linux sysfs directory for hwmon sensors (amd_energy fallback).
	DefaultHwmonPath = "/sys/class/hwmon"
)

type energyCounter struct {
	key        string
	energyPath string
	maxRangeUJ uint64
}

type raplSample struct {
	energyUJ uint64
	takenAt  time.Time
}

// CpuSensor reads CPU package-domain energy counters from sysfs and computes
// instantaneous average power draw in watts between consecutive ticks.
// Discovery priority (covering >90% of Linux x86 desktops/laptops):
//  1. /sys/class/powercap/intel-rapl:* (package-*)
//  2. /sys/class/powercap/intel-rapl-mmio:* (package-*)
//  3. /sys/class/hwmon/hwmon* (amd_energy socket energy*_input)
//
// It is not safe for concurrent use; Collector owns it in a single goroutine (ADR-05).
type CpuSensor struct {
	powercapPath string
	hwmonPath    string
	prev         map[string]raplSample
}

// NewCpuSensor creates a CpuSensor reading RAPL package domains from basePath.
// When basePath is empty, DefaultPowercapPath and DefaultHwmonPath are used.
// Passing a custom non-empty basePath disables host hwmon fallback for isolated tests.
func NewCpuSensor(basePath string) *CpuSensor {
	hwmonPath := ""
	if basePath == "" {
		basePath = DefaultPowercapPath
		hwmonPath = DefaultHwmonPath
	} else if basePath == DefaultPowercapPath {
		hwmonPath = DefaultHwmonPath
	}
	return NewCpuSensorWithPaths(basePath, hwmonPath)
}

// NewCpuSensorWithPaths creates a CpuSensor with explicit powercap and hwmon sysfs roots.
func NewCpuSensorWithPaths(powercapPath, hwmonPath string) *CpuSensor {
	return &CpuSensor{
		powercapPath: powercapPath,
		hwmonPath:    hwmonPath,
		prev:         make(map[string]raplSample),
	}
}

// Sample reads all readable CPU package energy counters and returns delta watts since the previous sample.
// It returns nil (never fake 0.0) on baseline ticks, permission errors, or unsupported hardware.
func (s *CpuSensor) Sample(now time.Time) (*float64, domain.SensorHealth) {
	counters, source, reason := s.discoverCounters()
	if len(counters) == 0 {
		return nil, domain.SensorHealth{
			Status: domain.SensorStatusUnavailable,
			Reason: reason,
		}
	}

	nextPrev := make(map[string]raplSample, len(counters))
	var (
		totalWatts float64
		deltaCount int
		readCount  int
		lastErr    error
	)

	for _, c := range counters {
		energyUJ, err := readUint64File(c.energyPath)
		if err != nil {
			lastErr = err
			continue
		}
		readCount++

		if prev, ok := s.prev[c.key]; ok {
			elapsed := now.Sub(prev.takenAt).Seconds()
			if elapsed > 0 {
				var deltaUJ uint64
				valid := false
				if energyUJ >= prev.energyUJ {
					deltaUJ = energyUJ - prev.energyUJ
					valid = true
				} else if c.maxRangeUJ > 0 && prev.energyUJ <= c.maxRangeUJ {
					deltaUJ = (c.maxRangeUJ - prev.energyUJ) + energyUJ
					valid = true
				}
				if valid {
					totalWatts += (float64(deltaUJ) / 1e6) / elapsed
					deltaCount++
				}
			}
		}

		nextPrev[c.key] = raplSample{
			energyUJ: energyUJ,
			takenAt:  now,
		}
	}

	s.prev = nextPrev

	if readCount == 0 {
		errReason := "no readable CPU energy counters"
		if lastErr != nil {
			errReason = lastErr.Error()
		}
		return nil, domain.SensorHealth{
			Status: domain.SensorStatusUnavailable,
			Reason: errReason,
		}
	}

	health := domain.SensorHealth{Status: domain.SensorStatusOK}
	if readCount < len(counters) {
		health = domain.SensorHealth{
			Status: domain.SensorStatusDegraded,
			Reason: fmt.Sprintf("read %d/%d %s counters", readCount, len(counters), source),
		}
	}

	if deltaCount == 0 {
		if health.Reason == "" {
			health.Reason = "baseline sample recorded"
		}
		return nil, health
	}

	return &totalWatts, health
}

func (s *CpuSensor) discoverCounters() ([]energyCounter, string, string) {
	if s.powercapPath != "" {
		entries, err := os.ReadDir(s.powercapPath)
		if err == nil {
			if c := discoverRAPLPrefix(s.powercapPath, entries, "intel-rapl:"); len(c) > 0 {
				return c, "intel-rapl", ""
			}
			if c := discoverRAPLPrefix(s.powercapPath, entries, "intel-rapl-mmio:"); len(c) > 0 {
				return c, "intel-rapl-mmio", ""
			}
		}
	}

	if s.hwmonPath != "" {
		if c := discoverAMDEnergyHwmon(s.hwmonPath); len(c) > 0 {
			return c, "amd_energy", ""
		}
	}

	return nil, "", "no readable RAPL or AMD hwmon package energy domains found"
}

func discoverRAPLPrefix(basePath string, entries []os.DirEntry, prefix string) []energyCounter {
	var pkgDirs []string
	for _, entry := range entries {
		name := entry.Name()
		if !strings.HasPrefix(name, prefix) {
			continue
		}
		dir := filepath.Join(basePath, name)
		domainName, err := readTrimmedFile(filepath.Join(dir, "name"))
		if err != nil {
			continue
		}
		// Only package-* domains avoid double-counting sub-zones (core/uncore/dram) and psys.
		if strings.HasPrefix(domainName, "package-") {
			pkgDirs = append(pkgDirs, dir)
		}
	}
	sort.Strings(pkgDirs)

	counters := make([]energyCounter, 0, len(pkgDirs))
	for _, dir := range pkgDirs {
		maxRangeUJ, _ := readUint64File(filepath.Join(dir, "max_energy_range_uj"))
		counters = append(counters, energyCounter{
			key:        dir,
			energyPath: filepath.Join(dir, "energy_uj"),
			maxRangeUJ: maxRangeUJ,
		})
	}
	return counters
}

func discoverAMDEnergyHwmon(hwmonPath string) []energyCounter {
	entries, err := os.ReadDir(hwmonPath)
	if err != nil {
		return nil
	}

	var counters []energyCounter
	for _, entry := range entries {
		if !strings.HasPrefix(entry.Name(), "hwmon") {
			continue
		}
		dir := filepath.Join(hwmonPath, entry.Name())
		name, err := readTrimmedFile(filepath.Join(dir, "name"))
		if err != nil || name != "amd_energy" {
			continue
		}
		files, err := os.ReadDir(dir)
		if err != nil {
			continue
		}

		var socketCounters []energyCounter
		var allCounters []energyCounter
		for _, f := range files {
			fname := f.Name()
			if !strings.HasPrefix(fname, "energy") || !strings.HasSuffix(fname, "_input") {
				continue
			}
			prefix := strings.TrimSuffix(fname, "_input")
			energyPath := filepath.Join(dir, fname)
			c := energyCounter{key: energyPath, energyPath: energyPath}
			allCounters = append(allCounters, c)

			// Prefer socket-level counters (Esocket*) to avoid double-counting Ecore*.
			if label, err := readTrimmedFile(filepath.Join(dir, prefix+"_label")); err == nil {
				if strings.HasPrefix(label, "Esocket") {
					socketCounters = append(socketCounters, c)
				}
			}
		}

		if len(socketCounters) > 0 {
			counters = append(counters, socketCounters...)
		} else {
			counters = append(counters, allCounters...)
		}
	}

	sort.Slice(counters, func(i, j int) bool { return counters[i].key < counters[j].key })
	return counters
}

func readTrimmedFile(path string) (string, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(string(data)), nil
}

func readUint64File(path string) (uint64, error) {
	raw, err := readTrimmedFile(path)
	if err != nil {
		return 0, err
	}
	return strconv.ParseUint(raw, 10, 64)
}
