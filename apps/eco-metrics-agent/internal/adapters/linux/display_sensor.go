package linux

import (
	"crypto/sha256"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

// DefaultDRMPath is the standard Linux sysfs directory for DRM display connectors.
const DefaultDRMPath = "/sys/class/drm"

type edidCacheEntry struct {
	hash   [sha256.Size]byte
	model  string
	inches float64
}

// DisplaySensor reads connected DRM connectors from sysfs (/sys/class/drm/card*-*),
// caching parsed EDID metadata by raw content hash.
// It is not safe for concurrent use; Collector owns it in a single goroutine (ADR-05).
type DisplaySensor struct {
	basePath string
	cache    map[string]edidCacheEntry
}

// NewDisplaySensor creates a DisplaySensor reading connectors from basePath.
// When basePath is empty, DefaultDRMPath is used.
func NewDisplaySensor(basePath string) *DisplaySensor {
	if basePath == "" {
		basePath = DefaultDRMPath
	}
	return &DisplaySensor{
		basePath: basePath,
		cache:    make(map[string]edidCacheEntry),
	}
}

// Sample scans connected DRM displays and returns their model, diagonal inches, and DPMS state.
func (s *DisplaySensor) Sample() ([]domain.DisplayReading, domain.SensorHealth) {
	entries, err := os.ReadDir(s.basePath)
	if err != nil {
		return nil, domain.SensorHealth{
			Status: domain.SensorStatusUnavailable,
			Reason: fmt.Sprintf("read drm dir: %v", err),
		}
	}

	var connectors []string
	for _, entry := range entries {
		name := entry.Name()
		if !isDRMConnector(name) {
			continue
		}
		connectors = append(connectors, filepath.Join(s.basePath, name))
	}
	sort.Strings(connectors)

	if len(connectors) == 0 {
		return nil, domain.SensorHealth{
			Status: domain.SensorStatusUnavailable,
			Reason: "no DRM display connectors found",
		}
	}

	var (
		readings []domain.DisplayReading
		degraded bool
		lastNote string
	)
	seen := make(map[string]struct{}, len(connectors))

	for _, dir := range connectors {
		status, err := readTrimmedFile(filepath.Join(dir, "status"))
		if err != nil || !strings.EqualFold(status, "connected") {
			continue
		}

		seen[dir] = struct{}{}
		model, inches, edidOK := s.readEDIDCached(dir)
		if !edidOK {
			degraded = true
			lastNote = "EDID unavailable for one or more connected displays"
		}
		if model == "" {
			model = filepath.Base(dir)
		}

		dpmsOn := true
		dpmsRaw, err := readTrimmedFile(filepath.Join(dir, "dpms"))
		if err != nil {
			degraded = true
			lastNote = fmt.Sprintf("dpms unreadable for %s", filepath.Base(dir))
		} else {
			dpmsOn = strings.EqualFold(dpmsRaw, "On")
		}

		readings = append(readings, domain.DisplayReading{
			Model:  model,
			Inches: inches,
			DPMSOn: dpmsOn,
		})
	}

	for path := range s.cache {
		if _, ok := seen[path]; !ok {
			delete(s.cache, path)
		}
	}

	if degraded {
		return readings, domain.SensorHealth{
			Status: domain.SensorStatusDegraded,
			Reason: lastNote,
		}
	}
	return readings, domain.SensorHealth{Status: domain.SensorStatusOK}
}

func (s *DisplaySensor) readEDIDCached(dir string) (string, float64, bool) {
	raw, err := os.ReadFile(filepath.Join(dir, "edid"))
	if err != nil || len(raw) < 128 {
		return "", 0, false
	}

	hash := sha256.Sum256(raw)
	if cached, ok := s.cache[dir]; ok && cached.hash == hash {
		return cached.model, cached.inches, cached.model != "" || cached.inches > 0
	}

	model, inches, ok := parseEDID(raw)
	if !ok {
		return "", 0, false
	}
	s.cache[dir] = edidCacheEntry{
		hash:   hash,
		model:  model,
		inches: inches,
	}
	return model, inches, true
}

func isDRMConnector(name string) bool {
	if !strings.HasPrefix(name, "card") {
		return false
	}
	idx := strings.IndexByte(name, '-')
	return idx > len("card") && idx < len(name)-1
}
