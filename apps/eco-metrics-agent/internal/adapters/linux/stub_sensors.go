package linux

import (
	"context"
	"os"
	"strings"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

const stubReason = "stub sensor (Task 6 pending)"

// StubSensorSuite returns deterministic synthetic readings until real Linux probes
// are implemented in Phase 2 Task 6.
type StubSensorSuite struct{}

// NewStubSensorSuite creates a StubSensorSuite implementing domain.SensorSuite.
func NewStubSensorSuite() *StubSensorSuite {
	return &StubSensorSuite{}
}

// Sample returns a safe synthetic TickReading with all four sensors marked OK.
func (s *StubSensorSuite) Sample(_ context.Context, _ int, _ string) domain.TickReading {
	user := strings.TrimSpace(os.Getenv("USER"))
	if user == "" {
		user = "unknown"
	}

	tz := time.Now().Location().String()
	locale := normalizeLocale(os.Getenv("LC_ALL"))
	if locale == "" {
		locale = normalizeLocale(os.Getenv("LANG"))
	}

	return domain.TickReading{
		ActiveUser:    user,
		IsAFK:         false,
		CPUPowerWatts: nil, // Never emit fake 0.0; Task 6 wires real RAPL readings.
		Displays: []domain.DisplayReading{
			{
				Model:  "Stub Display",
				Inches: 24,
				DPMSOn: true,
			},
		},
		PrintDeltas: nil,
		Timezone:    tz,
		Locale:      locale,
		SensorHealth: map[string]domain.SensorHealth{
			"CPU_RAPL":    {Status: domain.SensorStatusOK, Reason: stubReason},
			"DISPLAY_DRM": {Status: domain.SensorStatusOK, Reason: stubReason},
			"SESSION_AFK": {Status: domain.SensorStatusOK, Reason: stubReason},
			"PRINT_CUPS":  {Status: domain.SensorStatusOK, Reason: stubReason},
		},
	}
}

func normalizeLocale(raw string) string {
	val := strings.TrimSpace(raw)
	if val == "" {
		return ""
	}
	if i := strings.IndexByte(val, '.'); i >= 0 {
		val = val[:i]
	}
	val = strings.ReplaceAll(val, "_", "-")
	return val
}
