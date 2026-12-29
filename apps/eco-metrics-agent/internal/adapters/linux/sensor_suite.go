package linux

import (
	"context"
	"os"
	"strings"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

// LinuxSensorSuite composes the four real Linux probes (Candidate A / pure Go per ADR-07):
// CpuSensor (RAPL), DisplaySensor (DRM EDID/DPMS), SessionSensor (systemd-logind D-Bus),
// and PrintSensor (CUPS IPP over Unix socket).
type LinuxSensorSuite struct {
	cpu     *CpuSensor
	display *DisplaySensor
	session *SessionSensor
	print   *PrintSensor
	now     func() time.Time
}

// NewLinuxSensorSuite creates a LinuxSensorSuite configured with standard Linux paths.
func NewLinuxSensorSuite() *LinuxSensorSuite {
	return &LinuxSensorSuite{
		cpu:     NewCpuSensor(DefaultPowercapPath),
		display: NewDisplaySensor(DefaultDRMPath),
		session: NewSessionSensor(),
		print:   NewPrintSensor(DefaultCUPSSocketPath),
		now:     time.Now,
	}
}

// Sample executes all four probes within ctx's timeout and isolates individual sensor failures.
func (s *LinuxSensorSuite) Sample(ctx context.Context, afkThresholdSec int, lastCUPSJobID string) domain.TickReading {
	now := s.now()

	cpuWatts, cpuHealth := s.cpu.Sample(now)
	displays, displayHealth := s.display.Sample()
	user, isAFK, sessionHealth := s.session.Sample(ctx, now, afkThresholdSec)
	printDeltas, printHealth := s.print.Sample(ctx, lastCUPSJobID)

	locale := normalizeLocale(os.Getenv("LC_ALL"))
	if locale == "" {
		locale = normalizeLocale(os.Getenv("LANG"))
	}

	return domain.TickReading{
		ActiveUser:    user,
		IsAFK:         isAFK,
		CPUPowerWatts: cpuWatts,
		Displays:      displays,
		PrintDeltas:   printDeltas,
		Timezone:      resolveSystemTimezone(now),
		Locale:        locale,
		SensorHealth: map[string]domain.SensorHealth{
			"CPU_RAPL":    cpuHealth,
			"DISPLAY_DRM": displayHealth,
			"SESSION_AFK": sessionHealth,
			"PRINT_CUPS":  printHealth,
		},
	}
}

// SampleWithAcked executes all four probes within ctx's timeout using an explicit acked CUPS job-ID set
// and returns the list of currently retained CUPS job IDs for pruning on acknowledge.
func (s *LinuxSensorSuite) SampleWithAcked(
	ctx context.Context,
	afkThresholdSec int,
	acked map[string]struct{},
	legacyWatermark string,
) (domain.TickReading, []string) {
	now := s.now()

	cpuWatts, cpuHealth := s.cpu.Sample(now)
	displays, displayHealth := s.display.Sample()
	user, isAFK, sessionHealth := s.session.Sample(ctx, now, afkThresholdSec)
	printDeltas, presentIDs, printHealth := s.print.SampleWithAcked(ctx, acked, legacyWatermark)

	locale := normalizeLocale(os.Getenv("LC_ALL"))
	if locale == "" {
		locale = normalizeLocale(os.Getenv("LANG"))
	}

	return domain.TickReading{
		ActiveUser:    user,
		IsAFK:         isAFK,
		CPUPowerWatts: cpuWatts,
		Displays:      displays,
		PrintDeltas:   printDeltas,
		Timezone:      resolveSystemTimezone(now),
		Locale:        locale,
		SensorHealth: map[string]domain.SensorHealth{
			"CPU_RAPL":    cpuHealth,
			"DISPLAY_DRM": displayHealth,
			"SESSION_AFK": sessionHealth,
			"PRINT_CUPS":  printHealth,
		},
	}, presentIDs
}

// PrintBaseline queries CUPS for all currently retained terminal job IDs for cold-start seeding.
func (s *LinuxSensorSuite) PrintBaseline(ctx context.Context) ([]string, domain.SensorHealth) {
	return s.print.CompletedJobIDs(ctx)
}

func resolveSystemTimezone(now time.Time) string {
	if tz := strings.TrimSpace(os.Getenv("TZ")); tz != "" && !strings.EqualFold(tz, "Local") {
		return tz
	}
	if target, err := os.Readlink("/etc/localtime"); err == nil {
		if tz := extractZoneinfoName(target); tz != "" {
			return tz
		}
	}
	if data, err := os.ReadFile("/etc/timezone"); err == nil {
		if tz := strings.TrimSpace(string(data)); tz != "" {
			return tz
		}
	}
	return now.Location().String()
}

func extractZoneinfoName(symlinkTarget string) string {
	const marker = "zoneinfo/"
	idx := strings.Index(symlinkTarget, marker)
	if idx < 0 {
		return ""
	}
	return strings.TrimSpace(symlinkTarget[idx+len(marker):])
}
