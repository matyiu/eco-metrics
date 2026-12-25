package linux

import (
	"context"
	"os"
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
		Timezone:      now.Location().String(),
		Locale:        locale,
		SensorHealth: map[string]domain.SensorHealth{
			"CPU_RAPL":    cpuHealth,
			"DISPLAY_DRM": displayHealth,
			"SESSION_AFK": sessionHealth,
			"PRINT_CUPS":  printHealth,
		},
	}
}
