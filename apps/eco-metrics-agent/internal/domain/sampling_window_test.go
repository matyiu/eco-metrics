package domain

import (
	"encoding/json"
	"math"
	"strings"
	"testing"
	"time"
)

func floatPtr(v float64) *float64 { return &v }

func TestSamplingWindow_FreezeV1ShapeAndInvariants(t *testing.T) {
	w := NewSamplingWindow(300, 60)
	for i := range 60 {
		w.AddTick(TickReading{
			ActiveUser:    "rjeff",
			IsAFK:         i >= 45, // 45 active, 15 afk => 225s active, 75s afk
			CPUPowerWatts: floatPtr(float64(10 + (i % 5))),
			Displays: []DisplayReading{
				{Model: "DELL U2720Q", Inches: 27, DPMSOn: true},
			},
			Timezone: "Europe/Madrid",
			Locale:   "es-ES",
		})
	}
	if !w.IsFull() {
		t.Fatalf("expected window to be full after 60 ticks")
	}

	end := time.Date(2026, 12, 25, 14, 25, 0, 123000000, time.UTC)
	event, watermark := w.Freeze(
		end,
		AgentConfig{ClientID: "demo-tenant-01"},
		DeviceIdentity{DeviceID: "dev-123", Hostname: "arch-laptop"},
		HardwareProfile{CPUModel: "Intel Core i7"},
	)

	if event.SchemaVersion != "1.0" {
		t.Fatalf("expected schemaVersion 1.0, got %q", event.SchemaVersion)
	}
	if event.EventTime != "2026-12-25T14:25:00.123Z" {
		t.Fatalf("unexpected eventTime: %q", event.EventTime)
	}
	if watermark != "" {
		t.Fatalf("expected empty watermark, got %q", watermark)
	}
	if event.Activity.ActiveSeconds+event.Activity.AFKSeconds != 300 {
		t.Fatalf("time invariant violated: %d + %d != 300", event.Activity.ActiveSeconds, event.Activity.AFKSeconds)
	}
	if event.Activity.ActiveSeconds != 225 || event.Activity.AFKSeconds != 75 {
		t.Fatalf("unexpected activity split: %+v", event.Activity)
	}
	cpu := event.Hardware.CPU.PowerWatts
	if cpu == nil || cpu.Min != 10 || cpu.Max != 14 || math.Abs(cpu.Avg-12) > 1e-9 {
		t.Fatalf("unexpected cpu power watts: %+v", cpu)
	}
	if len(event.Hardware.Displays) != 1 || event.Hardware.Displays[0].PowerWatts != nil {
		t.Fatalf("expected DPMS On display powerWatts=nil, got %+v", event.Hardware.Displays)
	}

	raw, err := json.Marshal(event)
	if err != nil {
		t.Fatalf("marshal event: %v", err)
	}
	js := string(raw)
	if !strings.Contains(js, `"printing":[]`) {
		t.Fatalf("expected non-null empty printing array, got %s", js)
	}
	if !strings.Contains(js, `"powerWatts":null`) {
		t.Fatalf("expected explicit JSON null for DPMS On powerWatts, got %s", js)
	}
}

func TestSamplingWindow_RAPLUnavailableEmitsNull(t *testing.T) {
	w := NewSamplingWindow(300, 2)
	w.AddTick(TickReading{CPUPowerWatts: nil})
	w.AddTick(TickReading{CPUPowerWatts: nil})

	event, _ := w.Freeze(time.Now().UTC(), AgentConfig{ClientID: "c"}, DeviceIdentity{DeviceID: "d", Hostname: "h"}, HardwareProfile{})
	if event.Hardware.CPU.PowerWatts != nil {
		t.Fatalf("expected nil CPU powerWatts when RAPL unavailable, got %+v", event.Hardware.CPU.PowerWatts)
	}
	if event.Device.User != "unknown" {
		t.Fatalf("expected fallback user 'unknown', got %q", event.Device.User)
	}
	raw, err := json.Marshal(event)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	if !strings.Contains(string(raw), `"cpu":{"model":null,"powerWatts":null}`) {
		t.Fatalf("expected explicit null cpu fields, got %s", string(raw))
	}
}

func TestSamplingWindow_DPMSMajorityRule(t *testing.T) {
	// 4 ticks: display A is On 2/4 (50% => nil), display B is On 1/4 (25% => 0.0).
	w := NewSamplingWindow(300, 4)
	states := []struct{ a, b bool }{
		{true, true},
		{true, false},
		{false, false},
		{false, false},
	}
	for _, s := range states {
		w.AddTick(TickReading{
			Displays: []DisplayReading{
				{Model: "MonA", Inches: 24, DPMSOn: s.a},
				{Model: "MonB", Inches: 27, DPMSOn: s.b},
			},
		})
	}

	event, _ := w.Freeze(time.Now().UTC(), AgentConfig{ClientID: "c"}, DeviceIdentity{DeviceID: "d", Hostname: "h"}, HardwareProfile{})
	if len(event.Hardware.Displays) != 2 {
		t.Fatalf("expected 2 displays, got %d", len(event.Hardware.Displays))
	}
	if event.Hardware.Displays[0].PowerWatts != nil {
		t.Fatalf("expected MonA (50%% On) powerWatts=nil, got %v", *event.Hardware.Displays[0].PowerWatts)
	}
	if event.Hardware.Displays[1].PowerWatts == nil || *event.Hardware.Displays[1].PowerWatts != 0.0 {
		t.Fatalf("expected MonB (25%% On) powerWatts=0.0, got %v", event.Hardware.Displays[1].PowerWatts)
	}
}

func TestSamplingWindow_PrintDeltasAndCUPSWatermark(t *testing.T) {
	w := NewSamplingWindow(300, 2)
	w.AddTick(TickReading{
		PrintDeltas: []PrintDelta{
			{PrinterName: "OfficeLaser", ColorPages: 2, BWPages: 5, JobID: "41"},
			{PrinterName: "PDF", ColorPages: 0, BWPages: 3, JobID: "42"},
		},
	})
	w.AddTick(TickReading{
		PrintDeltas: []PrintDelta{
			{PrinterName: "OfficeLaser", ColorPages: 1, BWPages: 2, JobID: "45"},
		},
	})

	event, watermark := w.Freeze(time.Now().UTC(), AgentConfig{ClientID: "c"}, DeviceIdentity{DeviceID: "d", Hostname: "h"}, HardwareProfile{})
	if watermark != "45" {
		t.Fatalf("expected watermark '45', got %q", watermark)
	}
	if len(event.Printing) != 2 {
		t.Fatalf("expected 2 printing entries, got %+v", event.Printing)
	}
	if event.Printing[0].PrinterName != "OfficeLaser" || event.Printing[0].ColorPages != 3 || event.Printing[0].BWPages != 7 {
		t.Fatalf("unexpected OfficeLaser entry: %+v", event.Printing[0])
	}
	if event.Printing[1].PrinterName != "PDF" || event.Printing[1].ColorPages != 0 || event.Printing[1].BWPages != 3 {
		t.Fatalf("unexpected PDF entry: %+v", event.Printing[1])
	}
}

func TestSamplingWindow_DeduplicatesRepeatedCUPSJobIDsAcrossTicks(t *testing.T) {
	// Reproduces the real jeff-arch bug: 60 ticks in a 5m window all returning jobs 2..5.
	w := NewSamplingWindow(300, 60)
	jobs := []PrintDelta{
		{PrinterName: "PDF", ColorPages: 2, JobID: "2"},
		{PrinterName: "PDF", ColorPages: 2, JobID: "3"},
		{PrinterName: "PDF", BWPages: 2, JobID: "4"},
		{PrinterName: "PDF", ColorPages: 1, JobID: "5"},
	}
	for range 60 {
		w.AddTick(TickReading{PrintDeltas: jobs})
	}

	readIDs := w.ReadCUPSJobIDs()
	event, watermark := w.Freeze(time.Now().UTC(), AgentConfig{ClientID: "c"}, DeviceIdentity{DeviceID: "d", Hostname: "h"}, HardwareProfile{})
	if watermark != "5" {
		t.Fatalf("expected watermark '5', got %q", watermark)
	}
	if len(readIDs) != 4 || readIDs[0] != "2" || readIDs[3] != "5" {
		t.Fatalf("expected readIDs [2 3 4 5], got %+v", readIDs)
	}
	if len(event.Printing) != 1 || event.Printing[0].ColorPages != 5 || event.Printing[0].BWPages != 2 {
		t.Fatalf("expected exact PDF totals (5 color, 2 bw), got %+v", event.Printing)
	}
}

func TestSamplingWindow_DeduplicatesSameJobIDWithinSingleTick(t *testing.T) {
	w := NewSamplingWindow(300, 1)
	w.AddTick(TickReading{
		PrintDeltas: []PrintDelta{
			{PrinterName: "PDF", ColorPages: 3, JobID: " 99 "},
			{PrinterName: "PDF", ColorPages: 3, JobID: "99"},
		},
	})
	event, watermark := w.Freeze(time.Now().UTC(), AgentConfig{ClientID: "c"}, DeviceIdentity{DeviceID: "d", Hostname: "h"}, HardwareProfile{})
	if watermark != "99" {
		t.Fatalf("expected watermark '99', got %q", watermark)
	}
	if len(event.Printing) != 1 || event.Printing[0].ColorPages != 3 {
		t.Fatalf("expected duplicate in same tick counted once (3 color), got %+v", event.Printing)
	}
}

func TestSamplingWindow_AllowsEmptyJobIDAccumulation(t *testing.T) {
	w := NewSamplingWindow(300, 2)
	w.AddTick(TickReading{PrintDeltas: []PrintDelta{{PrinterName: "PDF", BWPages: 2}}})
	w.AddTick(TickReading{PrintDeltas: []PrintDelta{{PrinterName: "PDF", BWPages: 4}}})
	event, watermark := w.Freeze(time.Now().UTC(), AgentConfig{ClientID: "c"}, DeviceIdentity{DeviceID: "d", Hostname: "h"}, HardwareProfile{})
	if watermark != "" {
		t.Fatalf("expected empty watermark, got %q", watermark)
	}
	if len(event.Printing) != 1 || event.Printing[0].BWPages != 6 {
		t.Fatalf("expected empty JobID entries to accumulate (6 bw), got %+v", event.Printing)
	}
}
