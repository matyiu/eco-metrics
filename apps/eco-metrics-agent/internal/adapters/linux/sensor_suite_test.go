package linux

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

func TestLinuxSensorSuite_IsolatesSensorFailures(t *testing.T) {
	drmDir := t.TempDir()
	writeDRMConnector(t, drmDir, "card1-eDP-1", "connected", "On", buildSyntheticEDID("Built-in", 31, 17, 0, 0))

	suite := &LinuxSensorSuite{
		cpu:     NewCpuSensor(filepath.Join(t.TempDir(), "no-rapl")),
		display: NewDisplaySensor(drmDir),
		session: newSessionSensorWithClient(&fakeLogindClient{err: errors.New("no dbus")}),
		print:   NewPrintSensor(filepath.Join(t.TempDir(), "no-cups.sock")),
		now:     time.Now,
	}

	reading := suite.Sample(context.Background(), 300, "")
	for _, key := range []string{"CPU_RAPL", "DISPLAY_DRM", "SESSION_AFK", "PRINT_CUPS"} {
		if _, ok := reading.SensorHealth[key]; !ok {
			t.Fatalf("missing SensorHealth key %q", key)
		}
	}

	if reading.CPUPowerWatts != nil || reading.SensorHealth["CPU_RAPL"].Status != domain.SensorStatusUnavailable {
		t.Fatalf("expected CPU_RAPL UNAVAILABLE + nil, got %+v", reading.SensorHealth["CPU_RAPL"])
	}
	if reading.SensorHealth["DISPLAY_DRM"].Status != domain.SensorStatusOK || len(reading.Displays) != 1 {
		t.Fatalf("expected DISPLAY_DRM OK even when other sensors fail, got %+v", reading)
	}
	if reading.SensorHealth["SESSION_AFK"].Status != domain.SensorStatusUnavailable {
		t.Fatalf("expected SESSION_AFK UNAVAILABLE, got %+v", reading.SensorHealth["SESSION_AFK"])
	}
	if reading.SensorHealth["PRINT_CUPS"].Status != domain.SensorStatusUnavailable {
		t.Fatalf("expected PRINT_CUPS UNAVAILABLE, got %+v", reading.SensorHealth["PRINT_CUPS"])
	}
}

func TestExtractZoneinfoName(t *testing.T) {
	if got := extractZoneinfoName("../usr/share/zoneinfo/Europe/Berlin"); got != "Europe/Berlin" {
		t.Fatalf("expected Europe/Berlin, got %q", got)
	}
	if got := extractZoneinfoName("/usr/share/zoneinfo/Atlantic/Canary"); got != "Atlantic/Canary" {
		t.Fatalf("expected Atlantic/Canary, got %q", got)
	}
	if got := extractZoneinfoName("/etc/something/else"); got != "" {
		t.Fatalf("expected empty string, got %q", got)
	}
}
