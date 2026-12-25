package linux

import (
	"math"
	"os"
	"path/filepath"
	"testing"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

func buildSyntheticEDID(model string, wCm, hCm byte, dtdWMM, dtdHMM int) []byte {
	edid := make([]byte, 128)
	copy(edid[0:8], edidHeader)
	edid[21] = wCm
	edid[22] = hCm

	// Block 0 (offset 54): DTD with physical size in mm when provided.
	if dtdWMM > 0 && dtdHMM > 0 {
		b := edid[54:72]
		b[0] = 0x02 // non-zero pixel clock signals Detailed Timing Descriptor
		b[1] = 0x3A
		b[12] = byte(dtdWMM & 0xFF)
		b[13] = byte(dtdHMM & 0xFF)
		b[14] = byte(((dtdWMM >> 8) << 4) | ((dtdHMM >> 8) & 0x0F))
	}

	// Block 1 (offset 72): Monitor Name descriptor (tag 0xFC).
	b := edid[72:90]
	b[0], b[1], b[2], b[3], b[4] = 0x00, 0x00, 0x00, 0xFC, 0x00
	padded := model + "\n"
	if len(padded) > 13 {
		padded = padded[:13]
	}
	copy(b[5:18], padded)
	return edid
}

func writeDRMConnector(t *testing.T, base, name, status, dpms string, edid []byte) {
	t.Helper()
	dir := filepath.Join(base, name)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("mkdir %s: %v", dir, err)
	}
	if status != "" {
		if err := os.WriteFile(filepath.Join(dir, "status"), []byte(status+"\n"), 0o644); err != nil {
			t.Fatalf("write status: %v", err)
		}
	}
	if dpms != "" {
		if err := os.WriteFile(filepath.Join(dir, "dpms"), []byte(dpms+"\n"), 0o644); err != nil {
			t.Fatalf("write dpms: %v", err)
		}
	}
	if edid != nil {
		if err := os.WriteFile(filepath.Join(dir, "edid"), edid, 0o644); err != nil {
			t.Fatalf("write edid: %v", err)
		}
	}
}

func TestDisplaySensor_ParsesConnectedDisplaysAndDPMS(t *testing.T) {
	base := t.TempDir()
	// 53x30 cm => ~24.0 inches.
	edid1 := buildSyntheticEDID("Dell P2422H", 53, 30, 0, 0)
	// Fallback to DTD size: 597x336 mm => ~27.0 inches.
	edid2 := buildSyntheticEDID("HP E27 G5", 0, 0, 597, 336)

	writeDRMConnector(t, base, "card1-DP-1", "connected", "On", edid1)
	writeDRMConnector(t, base, "card1-HDMI-A-1", "connected", "Standby", edid2)
	writeDRMConnector(t, base, "card1-DP-2", "disconnected", "Off", edid1)

	sensor := NewDisplaySensor(base)
	readings, health := sensor.Sample()
	if health.Status != domain.SensorStatusOK {
		t.Fatalf("expected OK health, got %+v", health)
	}
	if len(readings) != 2 {
		t.Fatalf("expected 2 connected displays, got %d (%+v)", len(readings), readings)
	}

	if readings[0].Model != "Dell P2422H" || !readings[0].DPMSOn || math.Abs(readings[0].Inches-24.0) > 0.2 {
		t.Fatalf("unexpected display 0: %+v", readings[0])
	}
	if readings[1].Model != "HP E27 G5" || readings[1].DPMSOn || math.Abs(readings[1].Inches-27.0) > 0.2 {
		t.Fatalf("unexpected display 1: %+v", readings[1])
	}
}

func TestDisplaySensor_EDIDCacheInvalidatesOnMonitorChange(t *testing.T) {
	base := t.TempDir()
	writeDRMConnector(t, base, "card1-eDP-1", "connected", "On", buildSyntheticEDID("Panel A", 31, 17, 0, 0))

	sensor := NewDisplaySensor(base)
	r1, _ := sensor.Sample()
	if len(r1) != 1 || r1[0].Model != "Panel A" {
		t.Fatalf("expected Panel A, got %+v", r1)
	}

	// Replace EDID on same connector to simulate hot-plug swap.
	writeDRMConnector(t, base, "card1-eDP-1", "connected", "Off", buildSyntheticEDID("Panel B", 60, 34, 0, 0))
	r2, _ := sensor.Sample()
	if len(r2) != 1 || r2[0].Model != "Panel B" || r2[0].DPMSOn {
		t.Fatalf("expected updated Panel B (DPMS Off), got %+v", r2)
	}
}

func TestDisplaySensor_UnavailableWhenMissing(t *testing.T) {
	sensor := NewDisplaySensor(filepath.Join(t.TempDir(), "missing"))
	readings, health := sensor.Sample()
	if len(readings) != 0 || health.Status != domain.SensorStatusUnavailable {
		t.Fatalf("expected empty + UNAVAILABLE, got readings=%+v health=%+v", readings, health)
	}
}
