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

// DefaultPowercapPath is the standard Linux sysfs directory for Intel RAPL energy counters.
const DefaultPowercapPath = "/sys/class/powercap"

type raplSample struct {
	energyUJ uint64
	takenAt  time.Time
}

// CpuSensor reads Intel RAPL package-domain energy counters from sysfs and computes
// instantaneous average power draw in watts between consecutive ticks.
// It is not safe for concurrent use; Collector owns it in a single goroutine (ADR-05).
type CpuSensor struct {
	basePath string
	prev     map[string]raplSample
}

// NewCpuSensor creates a CpuSensor reading RAPL package domains from basePath.
// When basePath is empty, DefaultPowercapPath is used.
func NewCpuSensor(basePath string) *CpuSensor {
	if basePath == "" {
		basePath = DefaultPowercapPath
	}
	return &CpuSensor{
		basePath: basePath,
		prev:     make(map[string]raplSample),
	}
}

// Sample reads all readable RAPL package domains and returns delta watts since the previous sample.
// It returns nil (never fake 0.0) on baseline ticks, permission errors, or missing RAPL interfaces.
func (s *CpuSensor) Sample(now time.Time) (*float64, domain.SensorHealth) {
	entries, err := os.ReadDir(s.basePath)
	if err != nil {
		return nil, domain.SensorHealth{
			Status: domain.SensorStatusUnavailable,
			Reason: fmt.Sprintf("read powercap dir: %v", err),
		}
	}

	var pkgDirs []string
	for _, entry := range entries {
		name := entry.Name()
		if !strings.HasPrefix(name, "intel-rapl:") {
			continue
		}
		dir := filepath.Join(s.basePath, name)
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

	if len(pkgDirs) == 0 {
		return nil, domain.SensorHealth{
			Status: domain.SensorStatusUnavailable,
			Reason: "no Intel RAPL package domains found",
		}
	}

	nextPrev := make(map[string]raplSample, len(pkgDirs))
	var (
		totalWatts float64
		deltaCount int
		readCount  int
		lastErr    error
	)

	for _, dir := range pkgDirs {
		energyUJ, err := readUint64File(filepath.Join(dir, "energy_uj"))
		if err != nil {
			lastErr = err
			continue
		}
		readCount++

		maxRangeUJ, _ := readUint64File(filepath.Join(dir, "max_energy_range_uj"))
		if prev, ok := s.prev[dir]; ok {
			elapsed := now.Sub(prev.takenAt).Seconds()
			if elapsed > 0 {
				var deltaUJ uint64
				valid := false
				if energyUJ >= prev.energyUJ {
					deltaUJ = energyUJ - prev.energyUJ
					valid = true
				} else if maxRangeUJ > 0 && prev.energyUJ <= maxRangeUJ {
					deltaUJ = (maxRangeUJ - prev.energyUJ) + energyUJ
					valid = true
				}
				if valid {
					totalWatts += (float64(deltaUJ) / 1e6) / elapsed
					deltaCount++
				}
			}
		}

		nextPrev[dir] = raplSample{
			energyUJ: energyUJ,
			takenAt:  now,
		}
	}

	s.prev = nextPrev

	if readCount == 0 {
		reason := "no readable RAPL package domains"
		if lastErr != nil {
			reason = lastErr.Error()
		}
		return nil, domain.SensorHealth{
			Status: domain.SensorStatusUnavailable,
			Reason: reason,
		}
	}

	health := domain.SensorHealth{Status: domain.SensorStatusOK}
	if readCount < len(pkgDirs) {
		health = domain.SensorHealth{
			Status: domain.SensorStatusDegraded,
			Reason: fmt.Sprintf("read %d/%d RAPL package domains", readCount, len(pkgDirs)),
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
